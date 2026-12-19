import assert from "node:assert/strict";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { read, client, outcome } from "../src/chain.js";

const demo = process.env.CHECK_DEMO || "http://127.0.0.1:4174/";
const output = process.argv[2] || "evidence/browser.json";
if (fs.existsSync(output)) throw Error("Choose a new evidence path");
const config = JSON.parse(fs.readFileSync("public/deployment.json"));
const launch = {
  executablePath: process.env.CHECK_CHROME,
  channel: process.env.CHECK_CHROME_CHANNEL,
  args: process.env.CHECK_CHROME_ARGS
    ? JSON.parse(process.env.CHECK_CHROME_ARGS)
    : undefined,
};
const report = {
  address: config.address,
  demoUrl: demo,
  signing: "Browser Demo accounts",
  viewports: [],
  transactions: {},
  state: {},
};
const save = () =>
  fs.writeFileSync(
    output,
    JSON.stringify(
      report,
      (_, v) => (typeof v === "bigint" ? String(v) : v),
      2,
    ) + "\n",
  );
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function prepare(page) {
  if (!process.env.CHECK_RELAY) return;
  await page.route("https://studio.genlayer.com/api", async (route) => {
    const r = route.request();
    const response = await fetch(r.url(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: r.postData(),
      signal: AbortSignal.timeout(60000),
    });
    await route.fulfill({
      status: response.status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: await response.text(),
    });
  });
}
const browser = await chromium.launch(launch);
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
  });
  await prepare(page);
  await page.goto(demo);
  await page.locator("#record h2").waitFor({ timeout: 60000 });
  async function walletMenu() {
    await page.locator("#connect").click();
  }
  async function walletAction(name) {
    await page.getByRole("button", { name, exact: true }).click();
  }
  async function currentAddress() {
    await page
      .locator("#identity")
      .filter({ hasText: /0x[0-9a-f]{40}/i })
      .waitFor();
    return (await page.locator("#identity").innerText()).match(
      /0x[0-9a-f]{40}/i,
    )[0];
  }
  async function newWallet() {
    await walletMenu();
    await walletAction("Create test wallet");
    const address = await currentAddress();
    await walletMenu();
    await walletAction("Fund active test wallet");
    await page
      .getByText("Test faucet request completed.", { exact: true })
      .waitFor({ timeout: 60000 });
    await walletAction("Close");
    for (let i = 0; (await client.getBalance({ address })) === 0n; i++) {
      assert(i < 20);
      await delay(2000);
    }
    return address;
  }
  report.owner = (await newWallet()).toLowerCase();
  report.reviewer = (await newWallet()).toLowerCase();
  assert.notEqual(report.owner, report.reviewer);
  await walletMenu();
  await walletAction("Test wallet 1");
  async function sign(label, click) {
    const previous = await page
      .locator("#notice a")
      .getAttribute("href", { timeout: 1000 })
      .catch(() => null);
    await click();
    await page
      .getByRole("button", { name: "Sign and send", exact: true })
      .click();
    const receipt = page.locator("#notice a");
    await page.waitForFunction(
      (prior) => {
        const next = document.querySelector("#notice a")?.href;
        return next && next !== prior;
      },
      previous,
      { timeout: 90000 },
    );
    const hash = (await receipt.getAttribute("href")).split("/").at(-1);
    assert.match(hash, /^0x[\da-f]{64}$/);
    report.transactions[label] = { hash };
    save();
    console.log(label, hash);
    await page
      .getByText("Finalized · Execution succeeded · State read back", {
        exact: true,
      })
      .waitFor({ timeout: 300000 });
    const transaction = await client.getTransaction({ hash });
    assert.equal(
      transaction.from_address.toLowerCase(),
      label === "resolve" ? report.reviewer : report.owner,
    );
    const result = outcome(transaction);
    assert.equal(result.status, "FINALIZED");
    assert.equal(result.execution, "SUCCESS");
    assert.equal(result.consensus, "MAJORITY_AGREE");
    Object.assign(report.transactions[label], result);
    save();
  }
  await page.locator("summary").click();
  await page.locator("#delegate").fill(report.reviewer);
  await sign("create", () => page.locator("#start button").click());
  const id = await page.locator("#number").inputValue();
  await walletMenu();
  await walletAction("Test wallet 2");
  await sign("resolve", () => walletAction("Ratify split"));
  report.state[id] = JSON.parse(
    await read(config.address, "record", [BigInt(id)]),
  );
  assert.equal(report.state[id].status, "RATIFIED");
  save();
} finally {
  await browser.close();
}
