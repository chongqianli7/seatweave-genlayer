import { createClient } from "genlayer-js";
import { studionet } from "genlayer-js/chains";
import { TransactionHashVariant } from "genlayer-js/types";

export const chain = studionet;
export const client = createClient({ chain });
export const explorer = "https://explorer-studio.genlayer.com/tx/";
export const read = (address, functionName, args = []) =>
  client.readContract({
    address,
    functionName,
    args,
    transactionHashVariant: TransactionHashVariant.LATEST_FINAL,
  });
export const wait = (hash) =>
  client.waitForTransactionReceipt({
    hash,
    waitUntil: "finalized",
    fullTransaction: true,
    interval: 3000,
    retries: 100,
  });
export function outcome(t) {
  const records = t.consensus_data?.leader_receipt;
  const leader = Array.isArray(records)
    ? records.find((x) => x.mode === "leader")
    : records;
  const execution =
    t.txExecutionResultName === "FINISHED_WITH_RETURN"
      ? "SUCCESS"
      : (leader?.execution_result ?? t.txExecutionResultName);
  const payload = leader?.result?.payload;
  return {
    status: t.statusName,
    execution,
    consensus: t.result_name,
    reason:
      execution === "SUCCESS"
        ? null
        : (leader?.genvm_result?.stderr?.match(
            /UserError:\s*([A-Z_0-9]+)/,
          )?.[1] ??
          payload?.readable ??
          payload ??
          null),
  };
}
export const success = (result) =>
  result.status === "FINALIZED" && result.execution === "SUCCESS";
export async function write(account, provider, address, functionName, args) {
  const fees = await client.estimateTransactionFees();
  if (provider) {
    const [accounts, network] = await Promise.all([
      provider.request({ method: "eth_accounts" }),
      provider.request({ method: "eth_chainId" }),
    ]);
    if (
      accounts[0]?.toLowerCase() !== account.toLowerCase() ||
      Number(network) !== chain.id
    )
      throw Error("Wallet account or network changed before signing.");
  }
  return createClient({ chain, account, provider }).writeContract({
    address,
    functionName,
    args,
    value: 0n,
    fees,
  });
}
