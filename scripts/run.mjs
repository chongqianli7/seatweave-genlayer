import fs from "node:fs";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createClient } from "genlayer-js";
import { chain, client, read, wait, outcome, write } from "../src/chain.js";
import { createAccount, fund } from "../src/test-wallet.js";

const rpc = await fetch("https://studio.genlayer.com/api", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
});
assert.equal(Number((await rpc.json()).result), 61999);
assert.equal(chain.id, 61999);
const source = fs.readFileSync("contracts/main.py", "utf8");
const e = {
  chainId: chain.id,
  sourceSha256: createHash("sha256").update(source).digest("hex"),
  transactions: {},
  state: {},
};
const file = process.argv[2] || "evidence/script.json";
if (!process.argv.includes("--verify") && fs.existsSync(file))
  throw Error("Evidence already exists; choose another output");
const save = () =>
  fs.writeFileSync(
    file,
    JSON.stringify(e, (_, v) => (typeof v === "bigint" ? String(v) : v), 2) +
      "\n",
  );
if (process.argv.includes("--verify")) {
  const saved = JSON.parse(fs.readFileSync("evidence/script.json"));
  const config = JSON.parse(fs.readFileSync("public/deployment.json"));
  assert.equal(saved.address, config.address);
  assert.equal(saved.sourceSha256, e.sourceSha256);
  const deploy = await client.getTransaction({ hash: config.hash });
  assert.equal(deploy.data.contract_address, saved.address);
  const data = deploy.data.contract_code;
  assert(
    [
      Buffer.from(data, "base64"),
      Buffer.from(data),
      Buffer.from(data.replace(/^0x/, ""), "hex"),
    ].some((bytes) => bytes.equals(Buffer.from(source))),
  );
  for (const path of ["evidence/script.json", "evidence/browser.json"]) {
    const report = JSON.parse(fs.readFileSync(path));
    for (const [label, { hash, ...expected }] of Object.entries(
      report.transactions,
    )) {
      const actual = outcome(await client.getTransaction({ hash }));
      assert.deepEqual(actual, expected);
      assert.equal(actual.status, "FINALIZED");
      assert.equal(actual.consensus, "MAJORITY_AGREE");
      console.log(label, hash, actual);
    }
    for (const [id, state] of Object.entries(report.state))
      assert.deepEqual(
        JSON.parse(await read(saved.address, "record", [BigInt(id)])),
        state,
      );
  }
  console.log("Source bytes and latest-final records verified");
  process.exit(0);
}
const [owner, reviewer] = [createAccount(), createAccount()];
e.owner = owner.address.toLowerCase();
e.reviewer = reviewer.address.toLowerCase();
const onFinal = [];
async function tx(label, promise, expected = "SUCCESS") {
  const hash = await promise;
  e.transactions[label] = { hash };
  save();
  console.log(label, hash);
  onFinal.push(
    wait(hash)
      .then((r) => {
        Object.assign(e.transactions[label], outcome(r));
        save();
        return (
          r.statusName === "FINALIZED" && outcome(r).execution === expected
        );
      })
      .catch((error) => {
        console.error(error.message);
        return false;
      }),
  );
  const r = await client.waitForTransactionReceipt({
    hash,
    waitUntil: "decided",
    interval: 2200,
    retries: 100,
    fullTransaction: true,
  });
  assert.equal(outcome(r).execution, expected, JSON.stringify(outcome(r)));
  return r;
}
try {
  await Promise.all([fund(owner.address), fund(reviewer.address)]);
  for (const a of [owner, reviewer]) {
    for (
      let i = 0;
      (await client.getBalance({ address: a.address })) === 0n;
      i++
    ) {
      assert(i < 18, "Faucet balance unavailable");
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const fees = await client.estimateTransactionFees();
  const deployment = await tx(
    "deploy",
    createClient({ chain, account: owner }).deployContract({
      code: source,
      args: [],
      fees,
    }),
  );
  e.address = deployment.data.contract_address;
  save();
  const data = deployment.data.contract_code;
  assert(
    [
      Buffer.from(data, "base64"),
      Buffer.from(data),
      Buffer.from(data.replace(/^0x/, ""), "hex"),
    ].some((bytes) => bytes.equals(Buffer.from(source))),
  );
  e.deployedSourceMatches = true;
  save();
  const w = (account, name, ...args) =>
    write(account, undefined, e.address, name, args);

  await tx("draft", w(owner, "draft", "KEN", "UGA", 2022, 11, e.reviewer));
  await tx("owner", w(owner, "ratify", 1n), "ERROR");
  await tx("ratify", w(reviewer, "ratify", 1n));
  await tx("repeat", w(reviewer, "ratify", 1n), "ERROR");
  await tx("small", w(owner, "draft", "KEN", "IND", 2022, 5, e.reviewer));
  await tx("freeze", w(reviewer, "ratify", 2n));
  const receipts = {
    1: e.transactions.ratify.hash,
    2: e.transactions.freeze.hash,
  };
  const statuses = ["RATIFIED", "FROZEN"];
  const reasons = { owner: "DELEGATE_REQUIRED", repeat: "PLAN_FINAL" };

  assert((await Promise.all(onFinal)).every(Boolean));
  for (const [label, reason] of Object.entries(reasons))
    assert.equal(e.transactions[label].reason, reason);
  for (const id of [1, 2]) {
    e.state[id] = JSON.parse(await read(e.address, "record", [BigInt(id)]));
    assert.equal(e.state[id].status, statuses[id - 1]);
  }
  save();
  fs.writeFileSync(
    "public/deployment.json",
    JSON.stringify(
      {
        address: e.address,
        hash: e.transactions.deploy.hash,
        receipts,
        examples: [1, 2],
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(error.message);
  await Promise.allSettled(onFinal);
  process.exitCode = 1;
}
