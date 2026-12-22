// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IUnlockCallback} from "v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {ExpiringToken} from "./ExpiringToken.sol";

/// @title MeemsLauncher
/// @notice Launches a meemcoin in one call: an ExpiringToken and a plain Uniswap v4 pool with no hook, holding
/// the whole supply as one-sided liquidity above the starting price. Buyers bring the quote asset. The
/// position belongs to this contract, which has no way to remove it, so the liquidity is locked for good.
/// At `expiresAt` the token itself stops moving, which ends trading on every venue.
/// @dev No owner. Quote assets and fee destinations are fixed at deployment.
contract MeemsLauncher is IUnlockCallback, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Market {
        address creator;
        address quote;
        uint40 expiresAt;
        uint16 creatorShareBps;
        int24 tickLower;
        int24 tickUpper;
        uint128 liquidity;
    }

    struct LaunchParams {
        string name;
        string symbol;
        address quote;
        uint40 duration;
        /// @dev Share of collected fees for the creator. The treasury takes TREASURY_BPS, the survival pot the rest.
        uint16 creatorShareBps;
        /// @dev Starting price of the token in the quote asset, as a tick. Must be a multiple of TICK_SPACING.
        int24 startTick;
    }

    uint256 public constant SUPPLY = 1_000_000_000e18;
    /// @dev Kept back from the position so v4's rounding can never ask for more than exists. Stays locked here.
    uint256 public constant ROUNDING_RESERVE = 1e18;
    uint24 public constant LP_FEE = 10_000;
    int24 public constant TICK_SPACING = 200;
    uint16 public constant BPS = 10_000;
    uint16 public constant TREASURY_BPS = 2_000;
    uint16 public constant MAX_CREATOR_BPS = 6_000;
    uint40 public constant MIN_DURATION = 1 hours;
    uint40 public constant MAX_DURATION = 7 days;

    IPoolManager public immutable poolManager;
    address public immutable treasury;
    address public immutable survival;

    mapping(address quote => bool) public quoteAllowed;
    mapping(address token => Market) public markets;
    /// @notice Quote owed and not yet withdrawn, by recipient and quote asset.
    mapping(address recipient => mapping(address quote => uint256)) public owed;
    /// @notice Every quote unit this contract has collected as fees for a token, and each part of it.
    mapping(address token => uint256) public feesCollected;
    mapping(address token => uint256) public creatorFees;
    mapping(address token => uint256) public treasuryFees;
    mapping(address token => uint256) public survivalFees;

    event Launched(
        address indexed token,
        address indexed creator,
        address quote,
        uint40 expiresAt,
        uint16 creatorShareBps
    );
    event Collected(address indexed token, uint256 quoteFees, uint256 tokenFees);
    event Withdrawn(address indexed recipient, address indexed quote, uint256 amount);

    error ZeroAddress();
    error QuoteNotAllowed();
    error InvalidDuration();
    error InvalidShare();
    error InvalidTick();
    error UnknownMarket();
    error OnlyPoolManager();

    constructor(IPoolManager poolManager_, address treasury_, address survival_, address[] memory quotes) {
        if (address(poolManager_) == address(0) || treasury_ == address(0) || survival_ == address(0)) {
            revert ZeroAddress();
        }
        poolManager = poolManager_;
        treasury = treasury_;
        survival = survival_;
        for (uint256 i = 0; i < quotes.length; i++) {
            if (quotes[i] == address(0)) revert ZeroAddress();
            quoteAllowed[quotes[i]] = true;
        }
    }

    /// @notice Trading is open when this returns, and nothing about the market can change afterwards.
    function launch(LaunchParams calldata p) external nonReentrant returns (ExpiringToken token) {
        if (!quoteAllowed[p.quote]) revert QuoteNotAllowed();
        if (p.duration < MIN_DURATION || p.duration > MAX_DURATION) revert InvalidDuration();
        if (p.creatorShareBps > MAX_CREATOR_BPS) revert InvalidShare();
        int24 maxTick = TickMath.maxUsableTick(TICK_SPACING);
        if (p.startTick % TICK_SPACING != 0 || p.startTick <= -maxTick || p.startTick >= maxTick) {
            revert InvalidTick();
        }

        uint40 expiresAt = uint40(block.timestamp) + p.duration;
        token = new ExpiringToken(p.name, p.symbol, SUPPLY, expiresAt);
        bool tokenIs0 = address(token) < p.quote;

        // The pool's tick is the price of currency1 in currency0, so it flips when the token is currency1.
        int24 poolTick = tokenIs0 ? p.startTick : -p.startTick;
        (int24 lower, int24 upper) = tokenIs0 ? (poolTick, maxTick) : (-maxTick, poolTick);
        uint160 sqrtStart = TickMath.getSqrtPriceAtTick(poolTick);
        uint128 liquidity = _liquidityFor(SUPPLY - ROUNDING_RESERVE, lower, upper, tokenIs0);

        markets[address(token)] = Market({
            creator: msg.sender,
            quote: p.quote,
            expiresAt: expiresAt,
            creatorShareBps: p.creatorShareBps,
            tickLower: lower,
            tickUpper: upper,
            liquidity: liquidity
        });

        PoolKey memory key = poolKey(address(token));
        poolManager.initialize(key, sqrtStart);
        poolManager.unlock(abi.encode(address(token), int256(uint256(liquidity))));

        emit Launched(address(token), msg.sender, p.quote, expiresAt, p.creatorShareBps);
    }

    /// @notice Pulls the fees the locked position has earned and splits the quote part. Anyone may call it,
    /// before or after zero. The token part stays here for good, out of circulation.
    function collect(address token) external nonReentrant returns (uint256 quoteFees) {
        Market memory m = markets[token];
        if (m.quote == address(0)) revert UnknownMarket();
        uint256 before = IERC20(m.quote).balanceOf(address(this));
        uint256 tokensBefore = IERC20(token).balanceOf(address(this));
        poolManager.unlock(abi.encode(token, int256(0)));
        quoteFees = IERC20(m.quote).balanceOf(address(this)) - before;
        uint256 tokenFees = IERC20(token).balanceOf(address(this)) - tokensBefore;

        uint256 toCreator = quoteFees * m.creatorShareBps / BPS;
        uint256 toTreasury = quoteFees * TREASURY_BPS / BPS;
        // Rounding dust goes to the pot, so the parts always add up to the whole.
        uint256 toSurvival = quoteFees - toCreator - toTreasury;

        feesCollected[token] += quoteFees;
        creatorFees[token] += toCreator;
        treasuryFees[token] += toTreasury;
        survivalFees[token] += toSurvival;
        owed[m.creator][m.quote] += toCreator;
        owed[treasury][m.quote] += toTreasury;
        owed[survival][m.quote] += toSurvival;
        emit Collected(token, quoteFees, tokenFees);
    }

    /// @notice Sends the caller everything owed to them in `quote`.
    function withdraw(address quote) external nonReentrant returns (uint256 amount) {
        amount = owed[msg.sender][quote];
        owed[msg.sender][quote] = 0;
        if (amount != 0) IERC20(quote).safeTransfer(msg.sender, amount);
        emit Withdrawn(msg.sender, quote, amount);
    }

    function poolKey(address token) public view returns (PoolKey memory) {
        address quote = markets[token].quote;
        if (quote == address(0)) revert UnknownMarket();
        (address a, address b) = token < quote ? (token, quote) : (quote, token);
        return PoolKey({
            currency0: Currency.wrap(a),
            currency1: Currency.wrap(b),
            fee: LP_FEE,
            tickSpacing: TICK_SPACING,
            hooks: IHooks(address(0))
        });
    }

    /// @dev Adds the position at launch (positive delta) or collects its fees (zero delta). Never removes it.
    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        (address token, int256 liquidityDelta) = abi.decode(data, (address, int256));
        Market memory m = markets[token];
        PoolKey memory key = poolKey(token);
        (BalanceDelta delta,) = poolManager.modifyLiquidity(
            key,
            IPoolManager.ModifyLiquidityParams({
                tickLower: m.tickLower,
                tickUpper: m.tickUpper,
                liquidityDelta: liquidityDelta,
                salt: bytes32(0)
            }),
            ""
        );
        _clear(key.currency0, delta.amount0());
        _clear(key.currency1, delta.amount1());
        return "";
    }

    function _clear(Currency currency, int128 amount) private {
        if (amount < 0) {
            poolManager.sync(currency);
            IERC20(Currency.unwrap(currency)).safeTransfer(address(poolManager), uint256(-int256(amount)));
            poolManager.settle();
        } else if (amount > 0) {
            poolManager.take(currency, address(this), uint256(int256(amount)));
        }
    }

    /// @dev Liquidity for a one-sided position holding `amount` of the token and none of the quote.
    function _liquidityFor(uint256 amount, int24 lower, int24 upper, bool tokenIs0)
        private
        pure
        returns (uint128)
    {
        uint160 a = TickMath.getSqrtPriceAtTick(lower);
        uint160 b = TickMath.getSqrtPriceAtTick(upper);
        uint256 l = tokenIs0
            ? FullMath.mulDiv(amount, FullMath.mulDiv(a, b, 1 << 96), b - a)
            : FullMath.mulDiv(amount, 1 << 96, b - a);
        if (l > type(uint128).max) revert InvalidTick();
        return uint128(l);
    }
}
