import { createAccount } from "genlayer-js";
import { client } from "./chain.js";

export { createAccount };
export async function fund(address) {
  try {
    await client.request({
      method: "sim_fundAccount",
      params: [address, 1000000000000000000],
    });
  } catch (e) {
    if (!/\n0x[\da-f]{64}$/i.test(e.message)) throw e;
  }
}

const wallets = [];
export function renderWalletControls({
  actions,
  wallet,
  choose,
  updateIdentity,
  walletDialog,
  display,
  safe,
  button,
  el,
  close,
}) {
  actions.append(el("h4", "Demo / Test Wallet"));
  actions.append(
    button("Create test wallet", () =>
      safe(async () => {
        const account = createAccount();
        const entry = {
          mode: "Test wallet " + (wallets.length + 1),
          address: account.address,
          account,
        };
        wallets.push(entry);
        await choose(entry);
        close();
      }),
    ),
  );
  for (const entry of wallets)
    actions.append(
      button(entry.mode, () =>
        safe(async () => {
          await choose(entry);
          close();
        }),
      ),
    );
  if (wallet?.account)
    actions.append(
      button("Fund active test wallet", () =>
        safe(async () => {
          await fund(wallet.address);
          await updateIdentity();
          display("Test faucet request completed.");
        }),
      ),
    );
  actions.append(
    button("Reset test wallets", () =>
      safe(async () => {
        wallets.length = 0;
        if (wallet?.account) await choose(null);
        walletDialog();
      }),
    ),
  );
}
