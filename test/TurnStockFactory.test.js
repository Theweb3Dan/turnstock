const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("TurnStockFactory (wallet-connect public circles)", function () {
  let admin, alice, bob, carol, outsider;
  let tUSDC, tNVDA, tAAPL, factory;
  const CONTRIBUTION = ethers.parseUnits("10", 6); // 10 tUSDC
  const NAV = ethers.parseUnits("200", 6); // 200 tUSDC per whole stock

  beforeEach(async function () {
    [admin, alice, bob, carol, outsider] = await ethers.getSigners();

    const Mock = await ethers.getContractFactory("MockERC20");
    tUSDC = await Mock.deploy("Test USDC", "tUSDC", 6);
    tNVDA = await Mock.deploy("Test NVIDIA", "tNVDA", 18);
    tAAPL = await Mock.deploy("Test Apple", "tAAPL", 18);

    const Factory = await ethers.getContractFactory("TurnStockFactory");
    factory = await Factory.deploy(await tUSDC.getAddress(), [
      await tNVDA.getAddress(),
      await tAAPL.getAddress(),
    ]);

    await factory.setReferencePrice(await tNVDA.getAddress(), NAV);
    await factory.setReferencePrice(await tAAPL.getAddress(), NAV);
    // Stock inventory for payouts.
    await tNVDA.mint(await factory.getAddress(), ethers.parseUnits("1000", 18));
    await tAAPL.mint(await factory.getAddress(), ethers.parseUnits("1000", 18));
    // Members get test funds + approve.
    for (const m of [alice, bob, carol]) {
      await tUSDC.mint(m.address, ethers.parseUnits("1000", 6));
      await tUSDC.connect(m).approve(await factory.getAddress(), ethers.MaxUint256);
    }
  });

  async function createAndFill() {
    await factory.connect(alice).createCircle(3, CONTRIBUTION);
    await factory.connect(alice).join(0, await tNVDA.getAddress());
    await factory.connect(bob).join(0, await tAAPL.getAddress());
    await factory.connect(carol).join(0, await tNVDA.getAddress());
  }

  it("creates an open circle that anyone can join with a stock choice", async function () {
    await expect(factory.connect(alice).createCircle(3, CONTRIBUTION))
      .to.emit(factory, "CircleCreated")
      .withArgs(0, alice.address, 3, CONTRIBUTION);

    await expect(factory.connect(alice).join(0, await tNVDA.getAddress()))
      .to.emit(factory, "MemberJoined")
      .withArgs(0, alice.address, await tNVDA.getAddress(), 0);

    const c = await factory.getCircle(0);
    expect(c.memberCount).to.equal(1);
    expect(c.started).to.equal(false);

    const [wallets, stocks] = await factory.getMembers(0);
    expect(wallets[0]).to.equal(alice.address);
    expect(stocks[0]).to.equal(await tNVDA.getAddress());
  });

  it("starts automatically when the last seat fills, then rejects late joins", async function () {
    await factory.connect(alice).createCircle(3, CONTRIBUTION);
    await factory.connect(alice).join(0, await tNVDA.getAddress());
    await factory.connect(bob).join(0, await tAAPL.getAddress());
    await expect(factory.connect(carol).join(0, await tNVDA.getAddress()))
      .to.emit(factory, "CircleStarted")
      .withArgs(0);

    const c = await factory.getCircle(0);
    expect(c.started).to.equal(true);

    await expect(
      factory.connect(outsider).join(0, await tNVDA.getAddress())
    ).to.be.revertedWith("TurnStock: circle already started");
  });

  it("rejects duplicate joins, unknown stocks, and bad circle sizes", async function () {
    await expect(factory.createCircle(1, CONTRIBUTION)).to.be.revertedWith(
      "TurnStock: circle size must be 2-10"
    );
    await expect(factory.createCircle(11, CONTRIBUTION)).to.be.revertedWith(
      "TurnStock: circle size must be 2-10"
    );
    await factory.connect(alice).createCircle(3, CONTRIBUTION);
    await factory.connect(alice).join(0, await tNVDA.getAddress());
    await expect(
      factory.connect(alice).join(0, await tAAPL.getAddress())
    ).to.be.revertedWith("TurnStock: already a member");
    await expect(
      factory.connect(bob).join(0, outsider.address)
    ).to.be.revertedWith("TurnStock: unknown stock token");
  });

  it("runs a full circle: contribute, payout in chosen stock, rotation advances", async function () {
    await createAndFill();

    for (let round = 0; round < 3; round++) {
      for (const m of [alice, bob, carol]) {
        await factory.connect(m).contribute(0);
      }
      await factory.connect(outsider).payout(0); // anyone may trigger
    }

    const c = await factory.getCircle(0);
    expect(c.complete).to.equal(true);
    expect(c.currentRound).to.equal(3);

    // Pot per round = 30 tUSDC; NAV 200 -> 0.15 stock per payout.
    expect(await tNVDA.balanceOf(alice.address)).to.equal(ethers.parseUnits("0.15", 18));
    expect(await tAAPL.balanceOf(bob.address)).to.equal(ethers.parseUnits("0.15", 18));
    expect(await tNVDA.balanceOf(carol.address)).to.equal(ethers.parseUnits("0.15", 18));
    // Each member contributed 30 tUSDC total; pot went to admin counterparty.
    expect(await tUSDC.balanceOf(alice.address)).to.equal(ethers.parseUnits("970", 6));
    expect(await tUSDC.balanceOf(admin.address)).to.equal(ethers.parseUnits("90", 6));
    expect(await tUSDC.balanceOf(await factory.getAddress())).to.equal(0);
  });

  it("rejects early payout, double contribution, and non-member contribution", async function () {
    await createAndFill();
    await expect(factory.payout(0)).to.be.revertedWith(
      "TurnStock: round not fully funded"
    );
    await factory.connect(alice).contribute(0);
    await expect(factory.connect(alice).contribute(0)).to.be.revertedWith(
      "TurnStock: already contributed this round"
    );
    await expect(factory.connect(outsider).contribute(0)).to.be.revertedWith(
      "TurnStock: not a member"
    );
  });

  it("rejects contributions before the circle starts", async function () {
    await factory.connect(alice).createCircle(3, CONTRIBUTION);
    await factory.connect(alice).join(0, await tNVDA.getAddress());
    await expect(factory.connect(alice).contribute(0)).to.be.revertedWith(
      "TurnStock: circle not started"
    );
  });

  it("supports multiple independent circles", async function () {
    await createAndFill();
    await factory.connect(bob).createCircle(2, ethers.parseUnits("100", 6));
    expect(await factory.circleCount()).to.equal(2);
    const c1 = await factory.getCircle(1);
    expect(c1.size).to.equal(2);
    expect(c1.contribution).to.equal(ethers.parseUnits("100", 6));
    expect(c1.started).to.equal(false);
  });
});
