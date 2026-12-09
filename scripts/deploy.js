// TurnStock — Base Sepolia deploy script (NOT run yet).
//
// What it does:
//   1. Deploys the mock tokens: test USDC + tNVDA / tAAPL / tTSLA /
//      tGOOGL / tMETA stock tokens (all clearly test tokens).
//   2. Deploys TurnStockCircle with the member list below.
//   3. Sets a demo reference price (demo NAV) per stock token.
//   4. Funds the circle contract with stock inventory for payouts.
//
// Before running (future step, needs Daniel's own testnet wallet):
//   - Get Base Sepolia ETH from a faucet for the deployer wallet.
//   - Set env vars (never commit them, never put a real key in this repo):
//       DEPLOYER_PRIVATE_KEY=...   (a TESTNET-ONLY wallet key)
//       BASE_SEPOLIA_RPC_URL=...   (optional; defaults to https://sepolia.base.org)
//   - Replace the placeholder member addresses below with the real
//     testnet addresses of the 5 circle members.
//   - Run: npx hardhat run scripts/deploy.js --network baseSepolia
//
// Test USDC for members comes from the mock token's mint() — in a live
// demo the members would each mint/claim test USDC, then approve the
// circle contract for 500 tUSDC (5 rounds x 100).

const { ethers } = require("hardhat");

async function main() {
  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "No deployer account configured. Set DEPLOYER_PRIVATE_KEY (testnet-only wallet) first."
    );
  }
  console.log("Deploying TurnStock with:", deployer.address);

  const USDC = (n) => ethers.parseUnits(n.toString(), 6);
  const STOCK = (n) => ethers.parseUnits(n.toString(), 18);

  // TODO: replace with the 5 real testnet member addresses before deploying.
  const memberAddresses = [
    "0x0000000000000000000000000000000000000001",
    "0x0000000000000000000000000000000000000002",
    "0x0000000000000000000000000000000000000003",
    "0x0000000000000000000000000000000000000004",
    "0x0000000000000000000000000000000000000005",
  ];

  const Mock = await ethers.getContractFactory("MockERC20");

  const usdc = await Mock.deploy("Test USDC", "tUSDC", 6);
  await usdc.waitForDeployment();
  console.log("Test USDC:", await usdc.getAddress());

  const stockDefs = [
    ["Test NVIDIA", "tNVDA"],
    ["Test Apple", "tAAPL"],
    ["Test Tesla", "tTSLA"],
    ["Test Alphabet", "tGOOGL"],
    ["Test Meta", "tMETA"],
  ];
  const stocks = [];
  for (const [name, symbol] of stockDefs) {
    const s = await Mock.deploy(name, symbol, 18);
    await s.waitForDeployment();
    stocks.push(s);
    console.log(`${symbol}:`, await s.getAddress());
  }

  const Circle = await ethers.getContractFactory("TurnStockCircle");
  const circle = await Circle.deploy(
    await usdc.getAddress(),
    USDC(100), // fixed contribution per member per round
    memberAddresses,
    await Promise.all(stocks.map((s) => s.getAddress()))
  );
  await circle.waitForDeployment();
  const circleAddr = await circle.getAddress();
  console.log("TurnStockCircle:", circleAddr);

  // Demo NAV: 200 test USDC per whole stock token, and stock inventory.
  for (const s of stocks) {
    await (await circle.setReferencePrice(await s.getAddress(), USDC(200))).wait();
    await (await s.mint(circleAddr, STOCK(100))).wait();
  }
  console.log("Reference prices set and stock inventory funded.");
  console.log("Next: each member mints 500 tUSDC, approves the circle, and calls contribute() each round.");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
