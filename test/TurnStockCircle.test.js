const { expect } = require("chai");
const { ethers } = require("hardhat");

// TurnStock test suite — local Hardhat network only. All tokens are mocks.
//
// Setup used throughout:
// - 5 members, each contributes 100 test USDC (6 decimals) per round.
// - Pot per round = 500 test USDC.
// - Each member picks a different mock stock. Reference price (demo NAV)
//   for every stock = 200 test USDC per whole token.
// - So each payout = 500 / 200 = 2.5 stock tokens (18 decimals) = 2.5e18.

const USDC = (n) => ethers.parseUnits(n.toString(), 6);
const STOCK = (n) => ethers.parseUnits(n.toString(), 18);
const CONTRIBUTION = USDC(100);
const PRICE = USDC(200);

describe("TurnStockCircle", function () {
  let admin, members, outsider;
  let usdc, stocks, circle;
  const stockNames = [
    ["Test NVIDIA", "tNVDA"],
    ["Test Apple", "tAAPL"],
    ["Test Tesla", "tTSLA"],
    ["Test Alphabet", "tGOOGL"],
    ["Test Meta", "tMETA"],
  ];

  beforeEach(async function () {
    const signers = await ethers.getSigners();
    admin = signers[0];
    members = signers.slice(1, 6);
    outsider = signers[6];

    const Mock = await ethers.getContractFactory("MockERC20");
    usdc = await Mock.deploy("Test USDC", "tUSDC", 6);

    stocks = [];
    for (const [name, symbol] of stockNames) {
      stocks.push(await Mock.deploy(name, symbol, 18));
    }

    const Circle = await ethers.getContractFactory("TurnStockCircle");
    circle = await Circle.deploy(
      await usdc.getAddress(),
      CONTRIBUTION,
      members.map((m) => m.address),
      await Promise.all(stocks.map((s) => s.getAddress()))
    );
    const circleAddr = await circle.getAddress();

    // Fund members with contribution tokens for a full 5-round cycle.
    for (const m of members) {
      await usdc.mint(m.address, USDC(500));
      await usdc.connect(m).approve(circleAddr, USDC(500));
    }

    // Admin sets the demo NAV and funds the contract's stock inventory
    // (the demo swap counterparty inventory).
    for (const s of stocks) {
      await circle.setReferencePrice(await s.getAddress(), PRICE);
      await s.mint(circleAddr, STOCK(100));
    }
  });

  async function contributeAll() {
    for (const m of members) {
      await circle.connect(m).contribute(CONTRIBUTION);
    }
  }

  it("pays the first member in stock, not USDC, on a full round", async function () {
    await contributeAll();

    const member = members[0];
    const usdcBefore = await usdc.balanceOf(member.address);

    await expect(circle.payout())
      .to.emit(circle, "PaidOut")
      .withArgs(0, member.address, await stocks[0].getAddress(), STOCK(2.5), USDC(500));

    // Got 2.5 of their chosen stock...
    expect(await stocks[0].balanceOf(member.address)).to.equal(STOCK(2.5));
    // ...and no USDC payout — their USDC only went down by contributions.
    expect(await usdc.balanceOf(member.address)).to.equal(usdcBefore);
    // The pot left the contract (to the demo counterparty).
    expect(await usdc.balanceOf(await circle.getAddress())).to.equal(0);
    // Rotation advanced.
    expect(await circle.currentRound()).to.equal(1n);
    expect(await circle.complete()).to.equal(false);
  });

  it("rotates to the next member in the second round", async function () {
    await contributeAll();
    await circle.payout();

    await contributeAll();
    const member = members[1];
    await expect(circle.payout())
      .to.emit(circle, "PaidOut")
      .withArgs(1, member.address, await stocks[1].getAddress(), STOCK(2.5), USDC(500));

    expect(await stocks[1].balanceOf(member.address)).to.equal(STOCK(2.5));
    // First member received nothing extra this round.
    expect(await stocks[0].balanceOf(members[0].address)).to.equal(STOCK(2.5));
    expect(await circle.currentRound()).to.equal(2n);
  });

  it("rejects a contribution of the wrong amount", async function () {
    await expect(
      circle.connect(members[0]).contribute(USDC(99))
    ).to.be.revertedWith("TurnStock: wrong amount");
    await expect(
      circle.connect(members[0]).contribute(USDC(101))
    ).to.be.revertedWith("TurnStock: wrong amount");
  });

  it("rejects a contribution from a non-member", async function () {
    await usdc.mint(outsider.address, USDC(100));
    await usdc.connect(outsider).approve(await circle.getAddress(), USDC(100));
    await expect(
      circle.connect(outsider).contribute(CONTRIBUTION)
    ).to.be.revertedWith("TurnStock: not a member");
  });

  it("rejects a double contribution in the same round", async function () {
    await circle.connect(members[0]).contribute(CONTRIBUTION);
    await expect(
      circle.connect(members[0]).contribute(CONTRIBUTION)
    ).to.be.revertedWith("TurnStock: already contributed this round");
  });

  it("rejects an early payout before the round is fully funded", async function () {
    await expect(circle.payout()).to.be.revertedWith("TurnStock: round not fully funded");
    await circle.connect(members[0]).contribute(CONTRIBUTION);
    await circle.connect(members[1]).contribute(CONTRIBUTION);
    await expect(circle.payout()).to.be.revertedWith("TurnStock: round not fully funded");
  });

  it("completes a full cycle with every member receiving stock exactly once", async function () {
    for (let round = 0; round < 5; round++) {
      await contributeAll();
      await circle.payout();
    }

    expect(await circle.complete()).to.equal(true);
    expect(await circle.currentRound()).to.equal(5n);

    for (let i = 0; i < 5; i++) {
      // Each member holds exactly 2.5 of their own chosen stock...
      expect(await stocks[i].balanceOf(members[i].address)).to.equal(STOCK(2.5));
      // ...and spent exactly 500 tUSDC across the 5 rounds.
      expect(await usdc.balanceOf(members[i].address)).to.equal(0);
    }

    // No further contributions or payouts once complete.
    await expect(
      circle.connect(members[0]).contribute(CONTRIBUTION)
    ).to.be.revertedWith("TurnStock: circle complete");
    await expect(circle.payout()).to.be.revertedWith("TurnStock: circle complete");
  });
});
