// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./MockERC20.sol";

/// @title TurnStockCircle — an ajo/esusu rotating savings circle that pays
///        out in tokenized stock, not cash.
/// @notice How it works:
///         1. A circle is created with a FIXED member list and a fixed
///            contribution amount. Each member picks a stock token.
///         2. Every round, every member contributes the exact same amount
///            of the contribution token (test USDC in the demo).
///         3. When the pot is full, payout() converts the whole pot into
///            the stock token chosen by the member whose turn it is, at
///            the reference price stored in the contract, and sends the
///            stock to that member — and only that member.
///         4. The rotation advances. After the last member's round, the
///            circle is complete: everyone contributed the same, and
///            everyone received stock once.
///
///         There is no collector who can run with the pot: the contract
///         holds the funds and reads the payout recipient from its own
///         rotation state.
///
/// @dev DEMO NOTES (Base Sepolia testnet build for Base Stocks Maxxing):
///      - The "conversion" is a swap against pre-funded stock inventory:
///        the admin funds this contract with stock tokens, and at payout
///        the pot of contribution tokens goes to the admin (the demo
///        counterparty) while the stock goes to the member — priced at
///        an admin-set reference price per stock token (the demo NAV).
///        A production version would swap on a DEX and read a real
///        price feed instead of using an admin counterparty.
///      - All tokens here are test tokens. Nothing in this contract is a
///        security, and nothing here is investment advice.
contract TurnStockCircle {
    struct Member {
        address wallet;
        address stockToken; // the stock this member receives on their turn
    }

    address public immutable admin;
    MockERC20 public immutable contributionToken;
    uint256 public immutable contributionAmount;

    Member[] public members;
    mapping(address => bool) public isMember;

    /// @notice Demo NAV: contribution-token units per ONE WHOLE stock token
    ///         (e.g. 200e6 = 200 test USDC for a 6-decimal price).
    mapping(address => uint256) public referencePrice;

    uint256 public currentRound; // 0-based; also the index of whose turn it is
    bool public complete;

    mapping(uint256 => mapping(address => bool)) private _contributed;
    uint256 public contributionsThisRound;

    event CircleCreated(address[] members, uint256 contributionAmount);
    event ReferencePriceSet(address indexed stockToken, uint256 price);
    event Contributed(uint256 indexed round, address indexed member, uint256 amount);
    event PaidOut(
        uint256 indexed round,
        address indexed member,
        address indexed stockToken,
        uint256 stockAmount,
        uint256 potAmount
    );
    event CircleCompleted();

    constructor(
        address _contributionToken,
        uint256 _contributionAmount,
        address[] memory _memberWallets,
        address[] memory _memberStockTokens
    ) {
        require(_memberWallets.length >= 2, "TurnStock: need at least 2 members");
        require(_memberWallets.length == _memberStockTokens.length, "TurnStock: members/stocks length mismatch");
        require(_contributionAmount > 0, "TurnStock: contribution must be > 0");

        admin = msg.sender;
        contributionToken = MockERC20(_contributionToken);
        contributionAmount = _contributionAmount;

        for (uint256 i = 0; i < _memberWallets.length; i++) {
            require(_memberWallets[i] != address(0), "TurnStock: zero member address");
            require(!isMember[_memberWallets[i]], "TurnStock: duplicate member");
            isMember[_memberWallets[i]] = true;
            members.push(Member({wallet: _memberWallets[i], stockToken: _memberStockTokens[i]}));
        }

        emit CircleCreated(_memberWallets, _contributionAmount);
    }

    function memberCount() external view returns (uint256) {
        return members.length;
    }

    /// @notice The member whose turn it is in the current round.
    function memberOnTurn() external view returns (address wallet, address stockToken) {
        require(!complete, "TurnStock: circle complete");
        Member memory m = members[currentRound];
        return (m.wallet, m.stockToken);
    }

    function hasContributed(uint256 round, address member) external view returns (bool) {
        return _contributed[round][member];
    }

    /// @notice Admin sets the demo NAV for a stock token.
    function setReferencePrice(address stockToken, uint256 price) external {
        require(msg.sender == admin, "TurnStock: only admin");
        require(price > 0, "TurnStock: price must be > 0");
        referencePrice[stockToken] = price;
        emit ReferencePriceSet(stockToken, price);
    }

    /// @notice Contribute exactly `contributionAmount` for this round.
    ///         The amount is a parameter (rather than implicit) so the
    ///         exact-amount rule is enforced — and tested — in the contract.
    function contribute(uint256 amount) external {
        require(!complete, "TurnStock: circle complete");
        require(isMember[msg.sender], "TurnStock: not a member");
        require(amount == contributionAmount, "TurnStock: wrong amount");
        require(!_contributed[currentRound][msg.sender], "TurnStock: already contributed this round");

        _contributed[currentRound][msg.sender] = true;
        contributionsThisRound += 1;

        require(
            contributionToken.transferFrom(msg.sender, address(this), amount),
            "TurnStock: contribution transfer failed"
        );

        emit Contributed(currentRound, msg.sender, amount);
    }

    /// @notice Pay out the full pot as stock to the member whose turn it is.
    ///         Callable by anyone once the round is fully funded — the
    ///         recipient comes from contract state, not from the caller.
    function payout() external {
        require(!complete, "TurnStock: circle complete");
        require(
            contributionsThisRound == members.length,
            "TurnStock: round not fully funded"
        );

        Member memory recipient = members[currentRound];
        uint256 pot = contributionAmount * members.length;

        uint256 price = referencePrice[recipient.stockToken];
        require(price > 0, "TurnStock: reference price not set");

        // stockAmount = pot * 10^stockDecimals / price
        // (price is quoted in contribution-token units per whole stock token)
        MockERC20 stock = MockERC20(recipient.stockToken);
        uint256 stockAmount = (pot * (10 ** uint256(stock.decimals()))) / price;
        require(stockAmount > 0, "TurnStock: payout too small");
        require(stock.balanceOf(address(this)) >= stockAmount, "TurnStock: insufficient stock inventory");

        uint256 paidRound = currentRound;
        contributionsThisRound = 0;
        currentRound += 1;
        if (currentRound == members.length) {
            complete = true;
        }

        // The swap: pot -> admin (demo counterparty), stock -> member.
        require(
            contributionToken.transfer(admin, pot),
            "TurnStock: pot transfer failed"
        );
        require(stock.transfer(recipient.wallet, stockAmount), "TurnStock: stock transfer failed");

        emit PaidOut(paidRound, recipient.wallet, recipient.stockToken, stockAmount, pot);
        if (complete) {
            emit CircleCompleted();
        }
    }
}
