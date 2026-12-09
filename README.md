# TurnStock

**An ajo savings circle on Base where nobody takes cash out. Every payout lands as tokenized stocks.**

TurnStock is Daniel Okeke's entry for **Base Stocks Maxxing Season** (track: Meme and Community Economies).

> ⚠️ **Testnet demo — read this first.** Everything in this repo runs with
> **test tokens on a test network**. The "USDC" and the stock tokens
> (tNVDA, tAAPL, tTSLA, tGOOGL, tMETA) are mocks with no value. They are
> **not securities**, they confer no ownership in any company, and
> **nothing here is investment advice**.

**Live app:** https://theweb3dan.github.io/turnstock/ — the
**wallet-connect version**. Connect MetaMask or Coinbase Wallet, get free
test funds from the on-page faucets, take a seat in an open circle (or
create your own), contribute test tUSDC each round, and receive your
payout in your chosen mock stock. Public circles run on the
`TurnStockFactory` contract
([`0x9e967B7208099156dd7F721b844b28d1A484E752`](https://sepolia.basescan.org/address/0x9e967B7208099156dd7F721b844b28d1A484E752))
on Base Sepolia: anyone can create a circle (2–10 seats), join order is
the locked rotation order, and the circle starts automatically when it
fills.

**Onchain proof:** `TurnStockCircle` is deployed on **Base Sepolia** at
[`0x2af7E7eCe6bF5b79BE515ce80F7092524d57270e`](https://sepolia.basescan.org/address/0x2af7E7eCe6bF5b79BE515ce80F7092524d57270e),
and one complete 5-round circle has already run onchain: 25 contributions
+ 5 payouts, `complete = true`, every member holding exactly **2.5 of
their chosen stock token** and 0 tUSDC. Full record with every transaction
link: [DEPLOYMENT.md](DEPLOYMENT.md).

## What it is

Ajo/esusu is a rotating savings circle used by millions of people across West Africa: a group contributes a fixed amount on a schedule, and each round the whole pot goes to one member in turn. Existing onchain versions pay the pot out in cash or stablecoins — and the pot usually gets spent.

TurnStock changes one thing: **the payout is stock, not cash.**

1. Anyone creates a circle (size + fixed contribution) and members **join with their own wallets**, each picking the stock token they want to own. Join order is the rotation order, locked when the circle fills.
2. Every round, **every member contributes the exact same amount** of the contribution token (test USDC in the demo). Contributions are recorded onchain.
3. When the pot is full, `payout()` converts the whole pot into the **chosen stock of the member whose turn it is**, at the reference price stored in the contract, and sends the stock to that member — and only that member.
4. The rotation advances. After the last member's round the circle is **complete**: everyone contributed the same, and everyone received stock once.

There is no collector who can disappear with the pot. The contract holds the funds and reads the payout recipient from its own rotation state, not from whoever calls the function.

## How the demo "conversion" works (honest version)

The demo is deliberately simple:

- The contract admin sets a **reference price per stock token** (the *demo NAV* — e.g. 200 test USDC per whole tNVDA) and pre-funds the contract with stock-token inventory.
- At payout, the pot of contribution tokens goes to the admin (the demo counterparty) and the computed amount of stock goes to the member: `stockAmount = pot × 10^stockDecimals / referencePrice`.

A production version would replace the admin counterparty with a real DEX swap and the admin-set price with a real price feed. That swap is the only piece abstracted away in this demo, and it is abstracted openly.

## Contracts

| File | What it is |
|---|---|
| `contracts/TurnStockCircle.sol` | The circle: member list, locked rotation, `contribute()`, `payout()`, reference prices. |
| `contracts/MockERC20.sol` | Minimal ERC20 with a public `mint()` — used for test USDC and all mock stock tokens. Test tokens only. |

Rules enforced by `TurnStockCircle` (all covered by tests):

- Only members can contribute; non-members are rejected.
- Contributions must be **exactly** the fixed amount; wrong amounts are rejected.
- One contribution per member per round; double contributions are rejected.
- `payout()` reverts until every member has contributed that round (no early payout).
- Payout goes **only** to the member whose turn it is, in their chosen stock token — never in the contribution token.
- After the final round the circle is complete and rejects further contributions and payouts.

## Run the tests

```bash
npm install
npx hardhat test
```

Expected: **7 passing** — full round paying the right member in stock (not USDC), second-round rotation, wrong-amount rejection, non-member rejection, double-contribution rejection, early-payout rejection, and a full 5-round cycle completing with every member holding stock exactly once.

Tests run entirely on the local Hardhat network. No network access, no funds, no keys needed.

## Deployment (Base Sepolia) — done, full circle completed onchain

Deployed 1 Dec 2026 and one full circle executed onchain. See
[DEPLOYMENT.md](DEPLOYMENT.md) for contract addresses, all 5 payout
transactions, and the final chain-state verification.

To reproduce with your own testnet wallets:

1. Create **testnet-only** wallets and fund the deployer with Base Sepolia ETH from a faucet.
2. Set environment variables (never commit them; there are no keys in this repo):
   ```bash
   export DEPLOYER_PRIVATE_KEY=...        # testnet-only wallet
   export BASE_SEPOLIA_RPC_URL=...        # optional, defaults to https://sepolia.base.org
   ```
3. Run:
   ```bash
   node scripts/deploy-and-run.js
   ```
   This deploys tUSDC + 5 mock stocks + the circle, sets the demo NAV,
   funds inventory, mints 500 tUSDC per member, runs all 5 rounds, and
   verifies the final state.

## Layout

```
contracts/   TurnStockCircle.sol, MockERC20.sol
test/        TurnStockCircle.test.js (7 tests)
scripts/     deploy-and-run.js (deploy + full circle), bridge.js, deploy.js
app/         Static demo page (the live demo above)
preview/     Screenshots of the demo
```

## Status

Contract tested locally (7/7), deployed on Base Sepolia, one full circle
completed onchain (25 contributions, 5 stock payouts, 0 cash payouts).
Testnet only, test tokens only, no real funds — by design.
