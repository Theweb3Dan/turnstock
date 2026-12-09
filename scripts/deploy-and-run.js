// TurnStock — Base Sepolia deploy + full onchain circle run.
//
// Reads wallets from .env (gitignored, chmod 600):
//   DEPLOYER_PRIVATE_KEY / MEMBER1..5_PRIVATE_KEY (+ *_ADDRESS lines)
// Deploys tUSDC + 5 mock stocks + TurnStockCircle with the real member
// addresses, configures the circle exactly like the test suite
// (NAV 200 tUSDC/stock, 100 tUSDC stock inventory per token, 500 tUSDC
// minted per member, approvals), then runs the full 5-round cycle:
// every round all 5 members contribute 100 tUSDC from their own wallet,
// then payout() is called. Finally verifies chain state and prints a
// JSON summary (addresses + payout tx hashes) to stdout.
//
// Run:  npx hardhat compile && node scripts/deploy-and-run.js
// Requires: deployer funded with Base Sepolia ETH (faucet), and a small
// amount forwarded to each member for gas (done inside this script).

const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

function loadEnv() {
  const env = {};
  for (const line of fs.readFileSync(path.join(__dirname, "..", ".env"), "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

function artifact(name) {
  return JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "artifacts", "contracts", `${name}.sol`, `${name}.json`), "utf8")
  );
}

async function main() {
  const env = loadEnv();
  const rpc = env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
  const provider = new ethers.JsonRpcProvider(rpc);
  const deployer = new ethers.Wallet(env.DEPLOYER_PRIVATE_KEY, provider);
  const members = [1, 2, 3, 4, 5].map((i) => new ethers.Wallet(env[`MEMBER${i}_PRIVATE_KEY`], provider));

  const bal = await provider.getBalance(deployer.address);
  console.log("Deployer:", deployer.address, "balance:", ethers.formatEther(bal), "ETH");
  if (bal === 0n) throw new Error("Deployer has 0 Base Sepolia ETH — fund it from a faucet first.");

  // Fund each member with 0.002 ETH for gas if they are below that.
  for (const m of members) {
    const b = await provider.getBalance(m.address);
    if (b < ethers.parseEther("0.0015")) {
      const tx = await deployer.sendTransaction({ to: m.address, value: ethers.parseEther("0.002") });
      await tx.wait();
      console.log("Funded member", m.address, "tx", tx.hash);
    }
  }

  const USDC = (n) => ethers.parseUnits(n.toString(), 6);
  const STOCK = (n) => ethers.parseUnits(n.toString(), 18);
  const mock = artifact("MockERC20");
  const circleArt = artifact("TurnStockCircle");
  const deploy = async (art, args, signer) => {
    const f = new ethers.ContractFactory(art.abi, art.bytecode, signer);
    const c = await f.deploy(...args);
    await c.waitForDeployment();
    return c;
  };

  const usdc = await deploy(mock, ["Test USDC", "tUSDC", 6], deployer);
  console.log("tUSDC:", await usdc.getAddress());

  const stockDefs = [["Test NVIDIA", "tNVDA"], ["Test Apple", "tAAPL"], ["Test Tesla", "tTSLA"], ["Test Alphabet", "tGOOGL"], ["Test Meta", "tMETA"]];
  const stocks = [];
  for (const [name, sym] of stockDefs) {
    const s = await deploy(mock, [name, sym, 18], deployer);
    stocks.push(s);
    console.log(sym + ":", await s.getAddress());
  }

  const circle = await deploy(
    circleArt,
    [await usdc.getAddress(), USDC(100), members.map((m) => m.address), await Promise.all(stocks.map((s) => s.getAddress()))],
    deployer
  );
  const circleAddr = await circle.getAddress();
  console.log("TurnStockCircle:", circleAddr);

  // Configure exactly like the tests: NAV 200, inventory 100 per stock.
  for (const s of stocks) {
    await (await circle.setReferencePrice(await s.getAddress(), USDC(200))).wait();
    await (await s.mint(circleAddr, STOCK(100))).wait();
  }
  // Members: mint 500 tUSDC each and approve the circle.
  for (const m of members) {
    await (await usdc.mint(m.address, USDC(500))).wait();
    await (await usdc.connect(m).approve(circleAddr, USDC(500))).wait();
  }
  console.log("Circle configured; members funded with 500 tUSDC and approved.");

  // Full cycle: 5 rounds x (5 contributions + 1 payout).
  const payoutTxs = [];
  for (let round = 0; round < 5; round++) {
    for (const m of members) {
      await (await circle.connect(m).contribute(USDC(100))).wait();
    }
    const ptx = await (await circle.connect(deployer).payout()).wait();
    payoutTxs.push(ptx.hash);
    console.log(`Round ${round + 1} payout tx:`, ptx.hash);
  }

  // Verify from chain state.
  const complete = await circle.complete();
  const verification = [];
  for (let i = 0; i < 5; i++) {
    verification.push({
      member: members[i].address,
      stock: stockDefs[i][1],
      stockBalance: ethers.formatUnits(await stocks[i].balanceOf(members[i].address), 18),
      usdcBalance: ethers.formatUnits(await usdc.balanceOf(members[i].address), 6),
    });
  }
  console.log(JSON.stringify({
    network: "Base Sepolia (84532)",
    deployer: deployer.address,
    circle: circleAddr,
    usdc: await usdc.getAddress(),
    stocks: Object.fromEntries(await Promise.all(stocks.map(async (s, i) => [stockDefs[i][1], await s.getAddress()]))),
    payoutTxs,
    complete,
    verification,
  }, null, 2));
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
