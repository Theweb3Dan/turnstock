# TurnStock — Base Sepolia Deployment Record

## Status: ✅ DEPLOYED + FULL CIRCLE RUN ONCHAIN (1 Dec 2026)

TurnStockCircle is live on **Base Sepolia (chain 84532)** and one complete
5-round circle has been executed onchain: 25 contributions + 5 payouts,
verified from chain state — `complete = true`, every member holds exactly
**2.5 of their chosen stock token**, and every member's tUSDC balance is **0**.

All tokens are testnet mocks with no value. This is a testnet demo, not
investment advice.

## Funding path (how the deployer got Base Sepolia ETH)

1. **Google Cloud Web3 Faucet** → 0.05 ETH on **Ethereum Sepolia** to the
   deployer (Base Sepolia is not offered by that faucet).
   Faucet tx: `0x66b0c8e99185a68a744b5715070112c5e0e8fcfb8add2394796dde551296d642`
2. **Bridge** → 0.03 ETH from Ethereum Sepolia to Base Sepolia via the
   L1StandardBridge `0xfd0Bf71F60660E2f608ed56e1659C450eB113120`
   (`depositETH`, confirmed in L1 block 12251910; relayed to L2 after
   ~6 minutes of polling).
   Bridge tx: [`0xd3593e240dd9a6b714cf6339a6e17e6e72f7381c07fa4a06f2a5c394f9514ac0`](https://sepolia.etherscan.io/tx/0xd3593e240dd9a6b714cf6339a6e17e6e72f7381c07fa4a06f2a5c394f9514ac0)
3. `node scripts/deploy-and-run.js` deployed everything, forwarded
   0.002 ETH gas to each member, configured the circle, ran all 5 rounds,
   and verified the final state.

Remaining balances after the run: deployer ≈ 0.01945 ETH on Base Sepolia
and ≈ 0.02 ETH on Ethereum Sepolia; each member ≈ 0.00198 ETH.

## Contracts (Base Sepolia)

| Contract | Address | Basescan |
|---|---|---|
| **TurnStockCircle** | `0x2af7E7eCe6bF5b79BE515ce80F7092524d57270e` | https://sepolia.basescan.org/address/0x2af7E7eCe6bF5b79BE515ce80F7092524d57270e |
| tUSDC (Test USDC) | `0xc011C08698eF7149C240A0eAB0BCEb9E04188E57` | https://sepolia.basescan.org/address/0xc011C08698eF7149C240A0eAB0BCEb9E04188E57 |
| tNVDA (Test NVIDIA) | `0x3B9c6814CB2F681556C2938032278AA8862bFD97` | https://sepolia.basescan.org/address/0x3B9c6814CB2F681556C2938032278AA8862bFD97 |
| tAAPL (Test Apple) | `0xce98E2f5c07E7332a5Df32fC2Db6f97A26B3005A` | https://sepolia.basescan.org/address/0xce98E2f5c07E7332a5Df32fC2Db6f97A26B3005A |
| tTSLA (Test Tesla) | `0x48547a830F055Cc8C8DE08cd01487Bd786a8B428` | https://sepolia.basescan.org/address/0x48547a830F055Cc8C8DE08cd01487Bd786a8B428 |
| tGOOGL (Test Alphabet) | `0x0F15f45ef7Db40C6CeEEbC6b90109Cd0dAa4A969` | https://sepolia.basescan.org/address/0x0F15f45ef7Db40C6CeEEbC6b90109Cd0dAa4A969 |
| tMETA (Test Meta) | `0x2DFE678a259e584990F59EbCa5eCa8eF4FA328e2` | https://sepolia.basescan.org/address/0x2DFE678a259e584990F59EbCa5eCa8eF4FA328e2 |

Circle configuration: 5 members, contribution 100 tUSDC per member per
round, pot 500 tUSDC, reference price (demo NAV) 200 tUSDC per whole stock
token → each payout = 2.5 stock tokens. Contract pre-funded with 100
tokens of inventory per stock; each member minted 500 tUSDC.

## Payout transactions (one per round)

| Round | Paid member | Stock | Payout tx | Basescan |
|---|---|---|---|---|
| 1 | Member 1 `0x08511DAc16ecEA0CA5Ea1C5F36f7BAEE84c32C15` | tNVDA | `0x65180d5b46d0e57baa3bbb5208f9d6c017d9bc869a8193343e42209b84284f03` | https://sepolia.basescan.org/tx/0x65180d5b46d0e57baa3bbb5208f9d6c017d9bc869a8193343e42209b84284f03 |
| 2 | Member 2 `0x40552e2c788607bee60F39Ef5120413D2E3a6A4f` | tAAPL | `0xae7794ab09734236cc4bc6bec9a14a1083b19aabba39e5aa988bc72787e470d2` | https://sepolia.basescan.org/tx/0xae7794ab09734236cc4bc6bec9a14a1083b19aabba39e5aa988bc72787e470d2 |
| 3 | Member 3 `0x0aB7cCCf247fAccBEaA38700f930aB5fE32E955f` | tTSLA | `0x2b24213d06c8d239180d7263c4787080b043c526247ab377b6f4b7499aa43338` | https://sepolia.basescan.org/tx/0x2b24213d06c8d239180d7263c4787080b043c526247ab377b6f4b7499aa43338 |
| 4 | Member 4 `0xD352aC4880e43c0612e9d8e67D36f01E00Bdf338` | tGOOGL | `0x1e430160a7c8d6ea3268ac15fc1be7db4de07a3847947018e1987175651006ee` | https://sepolia.basescan.org/tx/0x1e430160a7c8d6ea3268ac15fc1be7db4de07a3847947018e1987175651006ee |
| 5 | Member 5 `0xB6956e6D687d7877e0c5e8CeC895C39fb554a7e0` | tMETA | `0xe6e23c17294032d2b7adc70b33d2d64d040b15003359ce3a176de612546fc874` | https://sepolia.basescan.org/tx/0xe6e23c17294032d2b7adc70b33d2d64d040b15003359ce3a176de612546fc874 |

## Final verification (read from chain state after round 5)

- `circle.complete()` = **true**
- Member 1: **2.5 tNVDA**, 0.0 tUSDC
- Member 2: **2.5 tAAPL**, 0.0 tUSDC
- Member 3: **2.5 tTSLA**, 0.0 tUSDC
- Member 4: **2.5 tGOOGL**, 0.0 tUSDC
- Member 5: **2.5 tMETA**, 0.0 tUSDC

## Wallets (fresh, testnet-only, generated locally 1 Dec 2026)

Keys live ONLY in `~/workspace/turnstock/.env` (chmod 600, gitignored) and
are never printed or committed. Public addresses:

| Role | Address |
|---|---|
| Deployer / admin | `0x162aa260b2E80274Cf04F84856624e33eCc9E794` |
| Member 1 (tNVDA) | `0x08511DAc16ecEA0CA5Ea1C5F36f7BAEE84c32C15` |
| Member 2 (tAAPL) | `0x40552e2c788607bee60F39Ef5120413D2E3a6A4f` |
| Member 3 (tTSLA) | `0x0aB7cCCf247fAccBEaA38700f930aB5fE32E955f` |
| Member 4 (tGOOGL) | `0xD352aC4880e43c0612e9d8e67D36f01E00Bdf338` |
| Member 5 (tMETA) | `0xB6956e6D687d7877e0c5e8CeC895C39fb554a7e0` |

## Scripts

- `scripts/bridge.js` — bridges deployer ETH from Ethereum Sepolia to
  Base Sepolia via the L1StandardBridge and polls for L2 arrival.
- `scripts/deploy-and-run.js` — deploys tUSDC + 5 stocks + TurnStockCircle
  with the real member addresses; sets NAV 200; funds inventory; mints
  500 tUSDC per member; approvals; runs all 5 rounds; verifies chain state.

## Frontend

`app/` is the wallet-connect live app (see the TurnStockFactory section
below). Earlier builds ran a local demo; that was replaced on 9 Dec 2026.

## Historical note — faucet attempts before the bridge route (1 Dec 2026)

Headless Base Sepolia faucets all failed for a fresh wallet (Alchemy and
QuickNode require a mainnet balance at the claiming address; Coinbase CDP
requires an account signup; Chainlink is browser wallet-connect only;
thirdweb's Base Sepolia faucet page 404s; Bware Labs returned HTTP 530;
several others were dead, captcha-gated, or required GitHub/WebAuthn).
The working route was: Google Cloud Web3 Faucet (L1 Sepolia) + the
official L1→L2 bridge, documented above.


---

# Wallet-connect public circles — TurnStockFactory (9 Dec 2026)

The proof circle above had a fixed member list. The public version lets
anyone join with their own wallet:

| Contract | Address | Basescan |
|---|---|---|
| **TurnStockFactory** | `0x9e967B7208099156dd7F721b844b28d1A484E752` | https://sepolia.basescan.org/address/0x9e967B7208099156dd7F721b844b28d1A484E752 |

- Reuses the same test tokens (tUSDC + tNVDA/tAAPL/tTSLA/tGOOGL/tMETA).
- Demo NAV 200 tUSDC per whole stock token for all five stocks; factory
  pre-funded with 10,000 of each mock stock as payout inventory.
- Anyone can `createCircle(size 2–10, contribution)`, `join(circleId,
  stockToken)` (join order = rotation order), `contribute(circleId)` once
  the circle fills and starts, and anyone can trigger `payout(circleId)`
  once a round is fully funded.
- Seed circle #0 created at deploy: 3 seats, 10 tUSDC/round, seats left
  open for the public (deployer took no seat).
  Tx: https://sepolia.basescan.org/tx/0x4fec4f444349398ce430fcaaf8ab23f09acca5e34ad9a8b814c1a46556aae9c8
- Live app: https://theweb3dan.github.io/turnstock/ (connect wallet →
  free test funds → join & contribute).
- Verified 9 Dec 2026: Hardhat suite 14/14 (7 original + 7 factory);
  full 3-member circle run end-to-end on a throwaway factory deployment
  (join → faucet-mint → approve → contribute ×3 rounds → payout ×3 →
  `complete = true`, each member +0.15 of their chosen stock) so public
  stats were not polluted with test wallets.
