// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./MockERC20.sol";

/// @title TurnStockFactory — public ajo/esusu savings circles that pay out
///        in tokenized stock, not cash.
/// @notice The wallet-connect version of TurnStock. Anyone can:
///         1. Create a circle (choose its size and fixed contribution).
///         2. Join an open circle and pick the stock token they want to
///            receive on their turn. Join order is the rotation order —
///            locked the moment the circle fills.
///         3. Once the circle is full it starts automatically. Every
///            round, every member contributes the exact same amount of
///            the contribution token (test USDC in the demo).
///         4. When the pot is full, anyone can call payout(): the whole
///            pot converts into the turn member's chosen stock at the
///            reference price and lands in that member's wallet — and
///            only theirs. The rotation advances until everyone has
///            received stock exactly once.
///
///         There is no collector who can run with the pot: the contract
///         holds the funds and reads the payout recipient from its own
///         rotation state.
///
/// @dev DEMO NOTES (Base Sepolia testnet build for Base Stocks Maxxing):
///      - The "conversion" is a swap against pre-funded stock inventory:
///        this contract is funded with mock stock tokens, and at payout
///        the pot of contribution tokens goes to the admin (the demo
///        counterparty) while the stock goes to the member — priced at
///        an admin-set reference price per stock token (the demo NAV).
///        A production version would swap on a DEX and read a real
///        price feed instead of using an admin counterparty.
///      - All tokens here are test tokens with no value. Nothing in this
///        contract is a security, and nothing here is investment advice.
///      - Demo limitation, stated plainly: a started circle needs every
///        member to contribute every round. If a member disappears
///        mid-circle the pot waits — there is no slashing or replacement
///        logic in this testnet build. No funds are at risk before a
///        circle fills, because contributions only open once it starts.
contract TurnStockFactory {
    struct Member {
        address wallet;
        address stockToken; // the stock this member receives on their turn
    }

    struct Circle {
        address creator;
        uint256 size; // seats; rounds == size
        uint256 contribution; // fixed amount per member per round
        uint256 currentRound; // 0-based; also index of whose turn it is
        uint256 contributionsThisRound;
        bool started; // true once the circle fills
        bool complete;
        Member[] members;
    }

    address public immutable admin;
    MockERC20 public immutable contributionToken;

    /// @notice The stock tokens members may choose from.
    address[] public stockTokens;
    mapping(address => bool) public isStockToken;

    /// @notice Demo NAV: contribution-token units per ONE WHOLE stock token
    ///         (e.g. 200e6 = 200 test USDC for a 6-decimal price).
    mapping(address => uint256) public referencePrice;

    Circle[] private _circles;
    mapping(uint256 => mapping(address => bool)) public isMember;
    mapping(uint256 => mapping(uint256 => mapping(address => bool))) private _contributed;

    event CircleCreated(uint256 indexed circleId, address indexed creator, uint256 size, uint256 contribution);
    event MemberJoined(uint256 indexed circleId, address indexed member, address indexed stockToken, uint256 seat);
    event CircleStarted(uint256 indexed circleId);
    event ReferencePriceSet(address indexed stockToken, uint256 price);
    event Contributed(uint256 indexed circleId, uint256 indexed round, address indexed member, uint256 amount);
    event PaidOut(
        uint256 indexed circleId,
        uint256 indexed round,
        address indexed member,
        address stockToken,
        uint256 stockAmount,
        uint256 potAmount
    );
    event CircleCompleted(uint256 indexed circleId);

    constructor(address _contributionToken, address[] memory _stockTokens) {
        require(_stockTokens.length > 0, "TurnStock: need at least one stock token");
        admin = msg.sender;
        contributionToken = MockERC20(_contributionToken);
        for (uint256 i = 0; i < _stockTokens.length; i++) {
            require(_stockTokens[i] != address(0), "TurnStock: zero stock token");
            require(!isStockToken[_stockTokens[i]], "TurnStock: duplicate stock token");
            isStockToken[_stockTokens[i]] = true;
            stockTokens.push(_stockTokens[i]);
        }
    }

    // ------------------------------------------------------------- admin

    /// @notice Admin sets the demo NAV for a stock token.
    function setReferencePrice(address stockToken, uint256 price) external {
        require(msg.sender == admin, "TurnStock: only admin");
        require(isStockToken[stockToken], "TurnStock: unknown stock token");
        require(price > 0, "TurnStock: price must be > 0");
        referencePrice[stockToken] = price;
        emit ReferencePriceSet(stockToken, price);
    }

    // ------------------------------------------------------------ circles

    /// @notice Create a new open circle. The creator takes a seat by
    ///         calling join() like everyone else — no privileged seat.
    function createCircle(uint256 size, uint256 contribution) external returns (uint256 circleId) {
        require(size >= 2 && size <= 10, "TurnStock: circle size must be 2-10");
        require(contribution > 0, "TurnStock: contribution must be > 0");

        circleId = _circles.length;
        Circle storage c = _circles.push();
        c.creator = msg.sender;
        c.size = size;
        c.contribution = contribution;

        emit CircleCreated(circleId, msg.sender, size, contribution);
    }

    /// @notice Take a seat in an open circle and pick your stock.
    ///         Seat order is rotation order. The circle starts the moment
    ///         the last seat fills.
    function join(uint256 circleId, address stockToken) external {
        Circle storage c = _circle(circleId);
        require(!c.started, "TurnStock: circle already started");
        require(c.members.length < c.size, "TurnStock: circle full");
        require(isStockToken[stockToken], "TurnStock: unknown stock token");
        require(!isMember[circleId][msg.sender], "TurnStock: already a member");

        uint256 seat = c.members.length;
        isMember[circleId][msg.sender] = true;
        c.members.push(Member({wallet: msg.sender, stockToken: stockToken}));
        emit MemberJoined(circleId, msg.sender, stockToken, seat);

        if (c.members.length == c.size) {
            c.started = true;
            emit CircleStarted(circleId);
        }
    }

    /// @notice Contribute exactly the circle's fixed amount for this round.
    function contribute(uint256 circleId) external {
        Circle storage c = _circle(circleId);
        require(c.started, "TurnStock: circle not started");
        require(!c.complete, "TurnStock: circle complete");
        require(isMember[circleId][msg.sender], "TurnStock: not a member");
        require(!_contributed[circleId][c.currentRound][msg.sender], "TurnStock: already contributed this round");

        _contributed[circleId][c.currentRound][msg.sender] = true;
        c.contributionsThisRound += 1;

        require(
            contributionToken.transferFrom(msg.sender, address(this), c.contribution),
            "TurnStock: contribution transfer failed"
        );

        emit Contributed(circleId, c.currentRound, msg.sender, c.contribution);
    }

    /// @notice Pay out the full pot as stock to the member whose turn it is.
    ///         Callable by anyone once the round is fully funded — the
    ///         recipient comes from contract state, not from the caller.
    function payout(uint256 circleId) external {
        Circle storage c = _circle(circleId);
        require(c.started, "TurnStock: circle not started");
        require(!c.complete, "TurnStock: circle complete");
        require(c.contributionsThisRound == c.size, "TurnStock: round not fully funded");

        Member memory recipient = c.members[c.currentRound];
        uint256 pot = c.contribution * c.size;

        uint256 price = referencePrice[recipient.stockToken];
        require(price > 0, "TurnStock: reference price not set");

        // stockAmount = pot * 10^stockDecimals / price
        // (price is quoted in contribution-token units per whole stock token)
        MockERC20 stock = MockERC20(recipient.stockToken);
        uint256 stockAmount = (pot * (10 ** uint256(stock.decimals()))) / price;
        require(stockAmount > 0, "TurnStock: payout too small");
        require(stock.balanceOf(address(this)) >= stockAmount, "TurnStock: insufficient stock inventory");

        uint256 paidRound = c.currentRound;
        c.contributionsThisRound = 0;
        c.currentRound += 1;
        if (c.currentRound == c.size) {
            c.complete = true;
        }

        // The swap: pot -> admin (demo counterparty), stock -> member.
        require(contributionToken.transfer(admin, pot), "TurnStock: pot transfer failed");
        require(stock.transfer(recipient.wallet, stockAmount), "TurnStock: stock transfer failed");

        emit PaidOut(circleId, paidRound, recipient.wallet, recipient.stockToken, stockAmount, pot);
        if (c.complete) {
            emit CircleCompleted(circleId);
        }
    }

    // --------------------------------------------------------------- views

    function circleCount() external view returns (uint256) {
        return _circles.length;
    }

    function stockTokenCount() external view returns (uint256) {
        return stockTokens.length;
    }

    function getCircle(uint256 circleId)
        external
        view
        returns (
            address creator,
            uint256 size,
            uint256 contribution,
            uint256 currentRound,
            uint256 contributionsThisRound,
            bool started,
            bool complete,
            uint256 memberCount
        )
    {
        Circle storage c = _circle(circleId);
        return (
            c.creator,
            c.size,
            c.contribution,
            c.currentRound,
            c.contributionsThisRound,
            c.started,
            c.complete,
            c.members.length
        );
    }

    /// @notice Members in rotation (join) order.
    function getMembers(uint256 circleId)
        external
        view
        returns (address[] memory wallets, address[] memory chosenStocks)
    {
        Circle storage c = _circle(circleId);
        wallets = new address[](c.members.length);
        chosenStocks = new address[](c.members.length);
        for (uint256 i = 0; i < c.members.length; i++) {
            wallets[i] = c.members[i].wallet;
            chosenStocks[i] = c.members[i].stockToken;
        }
    }

    function hasContributed(uint256 circleId, uint256 round, address member) external view returns (bool) {
        return _contributed[circleId][round][member];
    }

    function _circle(uint256 circleId) internal view returns (Circle storage) {
        require(circleId < _circles.length, "TurnStock: no such circle");
        return _circles[circleId];
    }
}
