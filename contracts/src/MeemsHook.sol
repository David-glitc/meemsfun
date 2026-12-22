// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {SafeCast} from "v4-core/src/libraries/SafeCast.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {
    BeforeSwapDelta,
    BeforeSwapDeltaLibrary,
    toBeforeSwapDelta
} from "v4-core/src/types/BeforeSwapDelta.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency, CurrencyLibrary} from "v4-core/src/types/Currency.sol";
import {FeeMath} from "./libraries/FeeMath.sol";

/// @title MeemsHook
/// @notice Enforces market expiry and the liquidity lock inside a Uniswap v4 pool, and takes the market fee
/// in the quote asset.
/// @dev Immutable: no owner, no upgrade, no pause (D11 stays open). One hook serves every market of a chain.
/// Fees are minted to the market vault as PoolManager ERC-6909 claims rather than taken as ERC-20, because
/// during a swap the PoolManager may not hold enough of the quote asset yet.
contract MeemsHook is IHooks {
    using PoolIdLibrary for PoolKey;
    using CurrencyLibrary for Currency;
    using SafeCast for uint256;

    struct Market {
        address vault;
        uint40 startedAt;
        uint40 expiresAt;
        bool quoteIsCurrency0;
        uint40 decayEndsAt;
        uint16 feeBps;
        uint16 startFeeBps;
    }

    IPoolManager public immutable poolManager;
    address public immutable factory;

    mapping(PoolId => Market) private _markets;

    event MarketRegistered(PoolId indexed poolId, address indexed vault, uint40 expiresAt);
    event FeeTaken(PoolId indexed poolId, uint256 quoteAmount, uint256 feeBps);

    error OnlyPoolManager();
    error OnlyFactory();
    error OnlyVault();
    error UnknownMarket();
    error AlreadyRegistered();
    error MarketExpired();
    error MarketNotExpired();
    /// @dev The pool could not fill the whole quote-specified amount, so the fee would exceed the agreed rate.
    error PartialFill();
    error HookNotImplemented();

    modifier onlyPoolManager() {
        if (msg.sender != address(poolManager)) revert OnlyPoolManager();
        _;
    }

    constructor(IPoolManager poolManager_, address factory_) {
        poolManager = poolManager_;
        factory = factory_;
        Hooks.validateHookPermissions(IHooks(address(this)), getHookPermissions());
    }

    /// @notice The permission set. Encodes to 0x2ACC in the low 14 bits of the hook address.
    function getHookPermissions() public pure returns (Hooks.Permissions memory) {
        return Hooks.Permissions({
            beforeInitialize: true,
            afterInitialize: false,
            beforeAddLiquidity: true,
            afterAddLiquidity: false,
            beforeRemoveLiquidity: true,
            afterRemoveLiquidity: false,
            beforeSwap: true,
            afterSwap: true,
            beforeDonate: false,
            afterDonate: false,
            beforeSwapReturnDelta: true,
            afterSwapReturnDelta: true,
            afterAddLiquidityReturnDelta: false,
            afterRemoveLiquidityReturnDelta: false
        });
    }

    // ---------------------------------------------------------------- registration

    /// @notice Commits a market's rules before its pool exists. Write-once.
    function register(PoolKey calldata key, Market calldata market) external {
        if (msg.sender != factory) revert OnlyFactory();
        PoolId id = key.toId();
        if (_markets[id].vault != address(0)) revert AlreadyRegistered();
        _markets[id] = market;
        emit MarketRegistered(id, market.vault, market.expiresAt);
    }

    function marketOf(PoolId id) external view returns (Market memory) {
        return _markets[id];
    }

    /// @notice The fee rate a swap would pay right now. Reverts for unknown or expired markets.
    function currentFeeBps(PoolId id) external view returns (uint256) {
        return _feeBps(_tradable(id));
    }

    // ---------------------------------------------------------------- pool creation and liquidity

    function beforeInitialize(address sender, PoolKey calldata key, uint160)
        external
        view
        onlyPoolManager
        returns (bytes4)
    {
        if (sender != factory) revert OnlyFactory();
        if (_markets[key.toId()].vault == address(0)) revert UnknownMarket();
        return IHooks.beforeInitialize.selector;
    }

    function beforeAddLiquidity(
        address sender,
        PoolKey calldata key,
        IPoolManager.ModifyLiquidityParams calldata,
        bytes calldata
    ) external view onlyPoolManager returns (bytes4) {
        Market storage market = _tradable(key.toId());
        if (sender != market.vault) revert OnlyVault();
        return IHooks.beforeAddLiquidity.selector;
    }

    /// @dev v4 also routes zero-delta "pokes" here, so fee collection on the position is locked too.
    function beforeRemoveLiquidity(
        address sender,
        PoolKey calldata key,
        IPoolManager.ModifyLiquidityParams calldata,
        bytes calldata
    ) external view onlyPoolManager returns (bytes4) {
        Market storage market = _markets[key.toId()];
        if (sender != market.vault) revert OnlyVault();
        if (block.timestamp < market.expiresAt) revert MarketNotExpired();
        return IHooks.beforeRemoveLiquidity.selector;
    }

    // ---------------------------------------------------------------- swaps

    function beforeSwap(
        address,
        PoolKey calldata key,
        IPoolManager.SwapParams calldata params,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, BeforeSwapDelta, uint24) {
        Market storage market = _tradable(key.toId());
        if (!_quoteIsSpecified(market, params)) {
            return (IHooks.beforeSwap.selector, BeforeSwapDeltaLibrary.ZERO_DELTA, 0);
        }

        uint256 feeBps = _feeBps(market);
        uint256 fee = _specifiedFee(params.amountSpecified, feeBps);
        _take(key, market, fee, feeBps);
        return (IHooks.beforeSwap.selector, toBeforeSwapDelta(fee.toInt128(), 0), 0);
    }

    function afterSwap(
        address,
        PoolKey calldata key,
        IPoolManager.SwapParams calldata params,
        BalanceDelta delta,
        bytes calldata
    ) external onlyPoolManager returns (bytes4, int128) {
        Market storage market = _tradable(key.toId());
        uint256 feeBps = _feeBps(market);
        int256 quoteDelta = market.quoteIsCurrency0 ? delta.amount0() : delta.amount1();

        if (_quoteIsSpecified(market, params)) {
            // The fee was charged on the full specified amount, so the pool must have filled all of it.
            int256 fee = int256(_specifiedFee(params.amountSpecified, feeBps));
            if (quoteDelta != params.amountSpecified + fee) revert PartialFill();
            return (IHooks.afterSwap.selector, 0);
        }

        // Sale: the pool paid out the gross quote. Purchase: the pool received the net quote.
        uint256 unspecifiedFee = quoteDelta >= 0
            ? FeeMath.feeOnGross(uint256(quoteDelta), feeBps)
            : FeeMath.feeOnNet(uint256(-quoteDelta), feeBps);
        _take(key, market, unspecifiedFee, feeBps);
        return (IHooks.afterSwap.selector, unspecifiedFee.toInt128());
    }

    // ---------------------------------------------------------------- internals

    /// @dev The whole expiry rule: at `expiresAt` and later, nothing here succeeds. No keeper is involved.
    function _tradable(PoolId id) private view returns (Market storage market) {
        market = _markets[id];
        if (market.vault == address(0)) revert UnknownMarket();
        if (block.timestamp >= market.expiresAt) revert MarketExpired();
    }

    function _feeBps(Market storage market) private view returns (uint256) {
        return FeeMath.currentFeeBps(
            market.feeBps, market.startFeeBps, market.startedAt, market.decayEndsAt, block.timestamp
        );
    }

    /// @dev Exact input (negative) names the gross quote paid; exact output (positive) names the net received.
    function _specifiedFee(int256 amountSpecified, uint256 feeBps) private pure returns (uint256) {
        return amountSpecified < 0
            ? FeeMath.feeOnGross(uint256(-amountSpecified), feeBps)
            : FeeMath.feeOnNet(uint256(amountSpecified), feeBps);
    }

    function _quoteIsSpecified(Market storage market, IPoolManager.SwapParams calldata params)
        private
        view
        returns (bool)
    {
        bool specifiedIsCurrency0 = params.zeroForOne == (params.amountSpecified < 0);
        return specifiedIsCurrency0 == market.quoteIsCurrency0;
    }

    function _take(PoolKey calldata key, Market storage market, uint256 fee, uint256 feeBps) private {
        if (fee == 0) return;
        Currency quote = market.quoteIsCurrency0 ? key.currency0 : key.currency1;
        poolManager.mint(market.vault, quote.toId(), fee);
        emit FeeTaken(key.toId(), fee, feeBps);
    }

    // ---------------------------------------------------------------- unused hooks

    function afterInitialize(address, PoolKey calldata, uint160, int24) external pure returns (bytes4) {
        revert HookNotImplemented();
    }

    function afterAddLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function afterRemoveLiquidity(
        address,
        PoolKey calldata,
        IPoolManager.ModifyLiquidityParams calldata,
        BalanceDelta,
        BalanceDelta,
        bytes calldata
    ) external pure returns (bytes4, BalanceDelta) {
        revert HookNotImplemented();
    }

    function beforeDonate(address, PoolKey calldata, uint256, uint256, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }

    function afterDonate(address, PoolKey calldata, uint256, uint256, bytes calldata)
        external
        pure
        returns (bytes4)
    {
        revert HookNotImplemented();
    }
}
