# Seatweave

[Assembly](https://chongqianli7.github.io/seatweave-genlayer/) · [Frozen proposal](https://chongqianli7.github.io/seatweave-genlayer/?id=2)

Two constituencies need a reproducible allocation without letting the proposal author supply population figures or approve their own plan. The signed result can serve as a seat register for a bilateral council. Consumers should use only RATIFIED records.

## Decision rule

The planner calls `draft("KEN","UGA",2022,11,delegateAddress)`. Only the named second address may call `ratify(id)`. Validators independently download a [public CSV mirror](https://github.com/datasets/population) of [World Bank population data](https://data.worldbank.org/indicator/SP.POP.TOTL). Strict equivalence requires identical ordered positive counts for the selected year. Missing, duplicate or invalid observations abort settlement and leave the DRAFT retryable.

Integer quotas are rounded down. Any remaining seat goes to the larger remainder, breaking ties by lexicographically greater code. Zero representation freezes the entire allocation. Both outcomes are final. To change a rule, draft a new proposal.

Proposals 1 and 3 ratified 6 seats for Kenya and 5 for Uganda using 54,252,461 and 47,312,719 residents. Proposal 2 froze a Kenya–India split of 0 and 5. The owner and a second attempt at ratification received DELEGATE_REQUIRED and PLAN_FINAL respectively.

The contract supports KEN, UGA, BRA, IND, CAN, JPN, FRA and DEU, years 2000–2022 and 3–51 seats. The mirror may lag or revise historical figures before settlement. Final records retain the counts used. Addresses establish distinct signers only. Councils must agree on representatives before drafting. No statutory mandate or vote execution is implied.

## Network and evidence

Stable Studionet 61999 · https://studio.genlayer.com/api

- [Contract 0xCd60811d1fa50291098f3800fa9787A695BC9801](https://explorer-studio.genlayer.com/address/0xCd60811d1fa50291098f3800fa9787A695BC9801)
- [Deployment](https://explorer-studio.genlayer.com/tx/0xcb0cf02e2caccbaf705b5d67a7ef700c4424cac95247c32e198a23a78e0cc58e)
- [Script signatures and rejections](evidence/script.json) · [Browser demo signatures](evidence/browser.json) · [GenVM lint and SDK validation](evidence/lint.txt)

Browse without a wallet. Connect an injected EIP-6963 or EIP-1193 wallet such as MetaMask or OKX to sign. Verify the sender, action and network in the confirmation. Follow the receipt and refresh by record number if the final read fails. Use `total()` and `record(id)` to integrate. IDs start at 1. Record values are JSON strings.

## Reproduce

Use Node 22+, Python 3 and uv. From the repository root:

```sh
npm ci
npm test
uvx --from genvm-linter genvm-lint check contracts/main.py
npm run verify
npm run build
npm run dev
```

Local tests use fixtures. Verification is read-only and compares deployment bytes, SHA-256, FINALIZED receipts, MAJORITY_AGREE, execution outcomes including expected errors, and latest-final records. The public build is dist only. Browser evidence used temporary signing accounts in a separate build. Hardware and extension signatures were not tested.

**Write operations for maintainers only.** `node scripts/run.mjs fresh.json` deploys a separate instance and runs transactions using ephemeral Studionet accounts. To exercise the configured instance, build with `npm run build:demo`, serve dist-demo on localhost port 4174 and run `CHECK_CHROME=/path/to/chromium node scripts/browser.mjs fresh-browser.json`. This creates real records and uses the test faucet. Never publish dist-demo. The scripts require available RPC and faucet services.

## Public visitor checks

Chromium loaded the published site through a network relay forwarding page assets and RPC calls. The checks opened the wallet selector without an extension, matched each example's receipt link and measured no horizontal overflow. These are simulated viewports, separate from the local browser signing run.

[1440 × 1000](evidence/visitor-1440-1.png) · [390 × 844, case 2](evidence/visitor-390-2.png) · [390 × 844, case 3](evidence/visitor-390-3.png)
