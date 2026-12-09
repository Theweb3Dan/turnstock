// Deploy TurnStockFactory (wallet-connect public circles) to Base Sepolia,
// reusing the existing test tokens from the 1 Dec deployment.
// Sets demo NAVs, funds stock inventory, and seeds one open public circle
// (3 seats, 10 tUSDC/round) so the first visitors have somewhere to join.
// The deployer takes NO seat in the seed circle — seats are for the public.
//
// Usage: node scripts/deploy-factory.js   (reads .env; never prints keys)
// Minimal .env loader (no dotenv dependency); values are never printed.
for (const line of require("fs").readFileSync(require("path").join(__dirname, "..", ".env"), "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim();
}
const { ethers } = require("ethers");
const fs = require("fs");
const path = require("path");

const TOKENS = {
  tUSDC: "0xc011C08698eF7149C240A0eAB0BCEb9E04188E57",
  tNVDA: "0x3B9c6814CB2F681556C2938032278AA8862bFD97",
  tAAPL: "0xce98E2f5c07E7332a5Df32fC2Db6f97A26B3005A",
  tTSLA: "0x48547a830F055Cc8C8DE08cd01487Bd786a8B428",
  tGOOGL: "0x0F15f45ef7Db40C6CeEEbC6b90109Cd0dAa4A969",
  tMETA: "0x2DFE678a259e584990F59EbCa5eCa8eF4FA328e2",
};
const STOCKS = ["tNVDA", "tAAPL", "tTSLA", "tGOOGL", "tMETA"];
const NAV = ethers.parseUnits("200", 6); // 200 tUSDC per whole stock token
const INVENTORY = ethers.parseUnits("10000", 18); // per stock

async function main() {
  const rpc = process.env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org";
  const provider = new ethers.JsonRpcProvider(rpc);
  const wallet = new ethers.Wallet(process.env.DEPLOYER_PRIVATE_KEY, provider);
  console.log("Deployer:", wallet.address);
  console.log("Balance:", ethers.formatEther(await provider.getBalance(wallet.address)), "ETH");

  const artifact = require("../artifacts/contracts/TurnStockFactory.sol/TurnStockFactory.json");
  const factoryContract = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const factory = await factoryContract.deploy(TOKENS.tUSDC, STOCKS.map((s) => TOKENS[s]));
  await factory.waitForDeployment();
  const factoryAddr = await factory.getAddress();
  console.log("TurnStockFactory deployed:", factoryAddr);

  const erc20 = ["function mint(address,uint256)", "function balanceOf(address) view returns(uint256)"];
  for (const s of STOCKS) {
    const tx1 = await factory.setReferencePrice(TOKENS[s], NAV);
    await tx1.wait();
    const stock = new ethers.Contract(TOKENS[s], erc20, wallet);
    const tx2 = await stock.mint(factoryAddr, INVENTORY);
    await tx2.wait();
    console.log(`${s}: NAV set, inventory funded (${ethers.formatUnits(await stock.balanceOf(factoryAddr), 18)})`);
  }

  // Seed one open public circle: 3 seats, 10 tUSDC per round.
  const seedTx = await factory.createCircle(3, ethers.parseUnits("10", 6));
  const receipt = await seedTx.wait();
  console.log("Seed circle created, tx:", receipt.hash);

  // Verify reads.
  console.log("circleCount:", (await factory.circleCount()).toString());
  const c = await factory.getCircle(0);
  console.log("Circle #0:", {
    creator: c.creator,
    size: c.size.toString(),
    contribution: ethers.formatUnits(c.contribution, 6) + " tUSDC",
    started: c.started,
    memberCount: c.memberCount.toString(),
  });
  console.log("Final deployer balance:", ethers.formatEther(await provider.getBalance(wallet.address)), "ETH");

  const record = {
    network: "Base Sepolia",
    chainId: 84532,
    deployedAt: new Date().toISOString(),
    factory: factoryAddr,
    tokens: TOKENS,
    navPerStock: "200 tUSDC",
    inventoryPerStock: "10000",
    seedCircle: { id: 0, size: 3, contribution: "10 tUSDC", tx: receipt.hash },
  };
  fs.writeFileSync(path.join(__dirname, "..", "factory-deployment.json"), JSON.stringify(record, null, 2));
  console.log("Wrote factory-deployment.json");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
