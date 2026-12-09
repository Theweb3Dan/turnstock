// TurnStock — bridge deployer ETH from Ethereum Sepolia (L1) to Base Sepolia (L2).
// Reads DEPLOYER_PRIVATE_KEY from .env (never printed).
// Calls L1StandardBridge.depositETH on Sepolia, then polls the Base Sepolia
// balance until the bridged amount arrives.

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

const BRIDGE = "0xfd0Bf71F60660E2f608ed56e1659C450eB113120";
const BRIDGE_ABI = ["function depositETH(uint32 _l2Gas, bytes calldata _data) payable"];
const AMOUNT = ethers.parseEther("0.03");

async function main() {
  const env = loadEnv();
  const l1 = new ethers.JsonRpcProvider(env.ETH_SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com");
  const l2 = new ethers.JsonRpcProvider(env.BASE_SEPOLIA_RPC_URL || "https://sepolia.base.org");
  const wallet = new ethers.Wallet(env.DEPLOYER_PRIVATE_KEY, l1);

  const l1Bal = await l1.getBalance(wallet.address);
  console.log("Deployer:", wallet.address);
  console.log("L1 Sepolia balance:", ethers.formatEther(l1Bal), "ETH");
  if (l1Bal < ethers.parseEther("0.035")) throw new Error("L1 balance too low to bridge 0.03 ETH + gas.");

  const l2Before = await l2.getBalance(wallet.address);
  console.log("Base Sepolia balance before:", ethers.formatEther(l2Before), "ETH");

  const bridge = new ethers.Contract(BRIDGE, BRIDGE_ABI, wallet);
  const tx = await bridge.depositETH(200000, "0x", { value: AMOUNT });
  console.log("Bridge tx sent:", tx.hash);
  const receipt = await tx.wait();
  console.log("Bridge tx confirmed in L1 block", receipt.blockNumber, "status", receipt.status);
  const l1After = await l1.getBalance(wallet.address);
  console.log("L1 Sepolia balance after bridge:", ethers.formatEther(l1After), "ETH");

  // Poll L2 for the bridged funds.
  const target = l2Before + AMOUNT - ethers.parseEther("0.0005"); // tolerate tiny variance
  for (let i = 0; i < 60; i++) {
    const b = await l2.getBalance(wallet.address);
    console.log(`Poll ${i + 1}: Base Sepolia balance ${ethers.formatEther(b)} ETH`);
    if (b >= target) {
      console.log("BRIDGE COMPLETE. Base Sepolia balance:", ethers.formatEther(b), "ETH");
      console.log(JSON.stringify({ bridgeTx: tx.hash, l2Balance: ethers.formatEther(b) }));
      return;
    }
    await new Promise((r) => setTimeout(r, 30000));
  }
  throw new Error("Timed out waiting for bridged funds on Base Sepolia after 30 min.");
}

main().catch((e) => { console.error(e.message || e); process.exitCode = 1; });
