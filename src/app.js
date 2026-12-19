import {
  chain,
  client,
  read,
  wait,
  outcome,
  success,
  write,
  explorer,
} from "./chain.js";

import "./style.css";

const $ = (id) => document.getElementById(id);
const el = (tag, text = "", className) =>
  Object.assign(document.createElement(tag), {
    textContent: text,
    className: className ?? "",
  });
const link = (label, href) =>
  Object.assign(el("a", label), { href, target: "_blank", rel: "noopener" });
const button = (label, action) =>
  Object.assign(el("button", label), { type: "button", onclick: action });
let demo,
  config,
  wallet,
  record,
  id,
  busy = false,
  revision = 0;
const providers = new Map();
const receipts = new Map();
const same = (a, b) => Boolean(a && b && a.toLowerCase() === b.toLowerCase());
const address = () => wallet?.address;
const call = (method, args = []) => read(config.address, method, args);
const display = (message, hash) => {
  $("notice").replaceChildren(el("span", message));
  if (hash)
    $("notice").append(" · ", link("Explorer receipt ↗", explorer + hash));
};
const safe = async (f) => {
  try {
    await f();
  } catch (e) {
    display(e.shortMessage ?? e.message);
  }
};
function walletDialog() {
  const area = $("providers"),
    actions = $("wallet-actions");
  area.replaceChildren();
  actions.replaceChildren();
  for (const { info, provider } of providers.values())
    area.append(
      button(info.name, () =>
        safe(async () => {
          const [account] = await provider.request({
            method: "eth_requestAccounts",
          });
          if (!account) throw Error("The wallet did not return an account.");
          await choose({ mode: info.name, address: account, provider });
          $("wallet").close();
        }),
      ),
    );
  if (!providers.size)
    area.append(
      el(
        "p",
        "No browser wallet detected. Open this page in a compatible wallet browser.",
      ),
    );
  if (wallet?.provider && wallet.network !== chain.id)
    actions.append(
      button("Switch to Stable Studionet", () => safe(switchNetwork)),
    );
  if (wallet)
    actions.append(
      button("Disconnect", () =>
        safe(async () => {
          await choose(null);
          $("wallet").close();
        }),
      ),
    );
  demo?.renderWalletControls({
    actions,
    wallet,
    choose,
    updateIdentity,
    walletDialog,
    display,
    safe,
    button,
    el,
    close: () => $("wallet").close(),
  });
}
async function switchNetwork() {
  const provider = wallet.provider;
  const chainId = "0xf22f";
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId }],
    });
  } catch (error) {
    if (error.code !== 4902) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId,
          chainName: "GenLayer Stable Studionet",
          nativeCurrency: { name: "GEN", symbol: "GEN", decimals: 18 },
          rpcUrls: chain.rpcUrls.default.http,
        },
      ],
    });
  }
  await updateIdentity();
  walletDialog();
}
async function updateIdentity() {
  const selected = wallet;
  if (!selected) {
    $("identity").textContent = "Read-only visitor";
    render();
    return;
  }
  selected.network = selected.provider
    ? Number(await selected.provider.request({ method: "eth_chainId" }))
    : chain.id;
  if (wallet !== selected) return;
  const role = same(selected.address, record?.owner)
    ? "Organizer"
    : same(selected.address, record?.delegate)
      ? "Delegate"
      : "Connected visitor";
  const base =
    selected.mode +
    " · " +
    selected.address +
    " · " +
    role +
    " · Chain " +
    selected.network;
  $("identity").textContent =
    base + (selected.network !== chain.id ? " · Switch network" : "");
  render();
  try {
    const balance = await client.getBalance({ address: selected.address });
    if (wallet === selected)
      $("identity").textContent +=
        " · " + (Number(balance) / 1e18).toPrecision(4) + " test GEN";
  } catch {
    if (wallet === selected)
      $("identity").textContent += " · Balance unavailable";
  }
}
function accountChanged(accounts) {
  safe(() => choose(accounts[0] ? { ...wallet, address: accounts[0] } : null));
}
function networkChanged() {
  safe(updateIdentity);
}
async function choose(next) {
  wallet?.provider?.removeListener?.("accountsChanged", accountChanged);
  wallet?.provider?.removeListener?.("chainChanged", networkChanged);
  wallet = next;
  wallet?.provider?.on?.("accountsChanged", accountChanged);
  wallet?.provider?.on?.("chainChanged", networkChanged);
  $("connect").textContent = wallet
    ? wallet.address.slice(0, 6) + "…" + wallet.address.slice(-4)
    : "Connect Wallet";
  await updateIdentity();
}
window.addEventListener("eip6963:announceProvider", ({ detail }) => {
  for (const [key, item] of providers)
    if (item.provider === detail.provider) providers.delete(key);
  providers.set(detail.info.rdns, detail);
  if ($("wallet").open) walletDialog();
});
window.dispatchEvent(new Event("eip6963:requestProvider"));
for (const [name, provider] of [
  ["OKX Wallet", window.okxwallet],
  ["MetaMask", window.ethereum?.isMetaMask ? window.ethereum : null],
  ["Browser wallet", window.ethereum?.isMetaMask ? null : window.ethereum],
]) {
  if (
    provider &&
    ![...providers.values()].some((entry) => entry.provider === provider)
  )
    providers.set(name, { info: { name }, provider });
}
$("connect").onclick = () => {
  walletDialog();
  $("wallet").showModal();
};
async function transact(method, args, title, redirect) {
  if (busy) return;
  if (!wallet) {
    display("Connect a wallet before signing.");
    $("connect").click();
    return;
  }
  if (wallet.network !== chain.id) {
    display("Switch the selected wallet to Stable Studionet (61999).");
    return;
  }
  if (!config?.address) {
    display("Deployment is not configured.");
    return;
  }
  busy = true;
  const signer = wallet;

  const prompt = $("confirm");
  let hash;
  try {
    const previous = redirect ? BigInt(await call("total")) : 0n;
    $("intent").textContent =
      title + "\n" + signer.address + "\nStable Studionet (61999)";
    prompt.returnValue = "";
    prompt.showModal();
    await new Promise((resolve) =>
      prompt.addEventListener("close", resolve, { once: true }),
    );
    if (prompt.returnValue !== "sign") {
      display("Signature canceled.");
      return;
    }
    if (signer !== wallet)
      throw Error("Wallet changed. Review the action again.");
    display("Waiting for signature…");
    hash = await write(
      signer.account ?? signer.address,
      signer.provider,
      config.address,
      method,
      args,
    );
    display("Submitted · Waiting for consensus and finality", hash);
    const result = outcome(await wait(hash));
    if (!success(result)) {
      display(
        "Finalized rejection · " +
          (reason[result.reason] ?? result.reason ?? "Inspect the receipt."),
        hash,
      );
      return;
    }
    try {
      if (!redirect) {
        receipts.set(String(args[0]), hash);
        await inspect(args[0]);
      }
      if (redirect) await redirect(hash, previous, signer.address, args);
      display("Finalized · Execution succeeded · State read back", hash);
    } catch {
      display(
        "Execution succeeded. Read the record again before retrying.",
        hash,
      );
    }
  } catch (error) {
    display(
      hash
        ? "Transaction submitted. Check its receipt before retrying."
        : error.code === 4001
          ? "Signature rejected."
          : (error.shortMessage ?? error.message),
      hash,
    );
  } finally {
    busy = false;
    render();
  }
}

const reason = {
  HOST_CANNOT_PLAY: "The host cannot compete.",
  ELEMENT_USED: "That element was used. Pick another.",
  PLAN_FINAL: "This vote has closed.",
  DELEGATE_REQUIRED: "Only the designated delegate may sign.",
  ROUND_CLOSED: "This round is closed.",
};
async function inspect(number) {
  const turn = ++revision;
  const raw = await call("record", [number]);
  if (turn !== revision) return;
  if (!raw) throw Error("No finalized record at this ID.");
  id = number;
  record = JSON.parse(raw);
  $("number").value = String(id);
  await updateIdentity();
}
async function created(hash, previous, creator, args) {
  const latest = BigInt(await call("total"));
  const matches = [];
  for (let n = latest; n > previous && n > latest - 30n; n--) {
    const candidate = JSON.parse(await call("record", [n]));
    if (
      same(candidate.host ?? candidate.owner, creator) &&
      candidate.codes.every((t, i) => t === args[i]) &&
      candidate.year === args[2] &&
      candidate.seats === args[3] &&
      same(candidate.delegate, args[4])
    )
      matches.push(n);
  }
  if (matches.length !== 1 || latest - previous > 30n)
    throw Error("Check the receipt for your record.");
  const n = matches[0];
  receipts.set(String(n), hash);
  await inspect(n);
  $("history").prepend(button("#" + n, () => safe(() => inspect(n))));
  document.querySelector("details").open = false;
}
function proof() {
  const hash = receipts.get(String(id)) ?? config.receipts[String(id)];
  $("proof").replaceChildren(
    link(
      "Contract ↗",
      "https://explorer-studio.genlayer.com/address/" + config.address,
    ),
  );
  if (hash) $("proof").append(link("Receipt ↗", explorer + hash));
}
$("lookup").onsubmit = (e) => {
  e.preventDefault();
  safe(() => inspect(BigInt($("number").value)));
};
safe(async () => {
  if (import.meta.env.MODE === "demo") demo = await import("./test-wallet.js");
  config = await (await fetch("./deployment.json")).json();
  const total = Number(await call("total"));
  for (let n = total; n > Math.max(0, total - 15); n--)
    $("history").append(button("#" + n, () => safe(() => inspect(BigInt(n)))));
  await inspect(BigInt(new URLSearchParams(location.search).get("id") || 1));
});

for (const code of "KEN UGA BRA IND CAN JPN FRA DEU".split(" "))
  for (const key of ["left", "right"]) $(key).add(new Option(code, code));
$("right").value = "UGA";
$("start").onsubmit = (e) => {
  e.preventDefault();
  const args = [
    $("left").value,
    $("right").value,
    Number($("year").value),
    Number($("seats").value),
    $("delegate").value,
  ];
  if (args[0] === args[1] || same(args[4], address()))
    return display("Use distinct regions and an independent delegate.");
  transact(
    "draft",
    args,
    "Draft " +
      args[3] +
      " seats for " +
      args.slice(0, 2).join(" / ") +
      " in " +
      args[2] +
      " with " +
      args[4],
    created,
  );
};
function render() {
  if (!record) return;
  const {
    codes,
    year,
    seats,
    status,
    owner,
    delegate,
    populations,
    allocation,
  } = record;
  const panel = $("record");
  panel.replaceChildren(
    el("small", "PROPOSAL " + id + "  /  " + year + "  /  " + status),
    el("h2", codes.join(" + ")),
  );
  const map = el("div", "", "map");
  for (let i = 0; i < seats; i++) {
    const seat = el("i", "", allocation ? (i < allocation[0] ? "a" : "b") : "");
    seat.style.setProperty("--i", i);
    map.append(seat);
  }
  panel.append(map, el("p", seats + " seats · Largest remainder"));
  codes.forEach((code, i) =>
    panel.append(
      el(
        "p",
        code +
          "   " +
          (allocation
            ? populations[i].toLocaleString("en-US") +
              " residents  /  " +
              allocation[i] +
              " seats"
            : "Awaiting co-signature"),
        i ? "second" : "first",
      ),
    ),
  );
  panel.append(
    el("small", "Organizer " + owner),
    el("small", "Delegate " + delegate),
  );
  if (status === "DRAFT") {
    panel.append(
      el("p", "The delegate can request an independent census check."),
    );
    if (same(delegate, address()))
      panel.append(
        button("Ratify split", () =>
          transact(
            "ratify",
            [id],
            "Verify population and resolve proposal " + id,
          ),
        ),
      );
  } else
    panel.append(
      el(
        "p",
        status === "FROZEN"
          ? "One region received no seat. Draft a larger council."
          : "Both regions represented. Allocation is final.",
      ),
    );
  panel.append(
    link("Population series ↗", "https://github.com/datasets/population"),
  );
  proof();
}
