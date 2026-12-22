// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {CustomRevert} from "v4-core/src/libraries/CustomRevert.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolDonateTest} from "v4-core/src/test/PoolDonateTest.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {LiquidityAmounts} from "v4-core/test/utils/LiquidityAmounts.sol";
import {HookMiner} from "../../script/HookMiner.sol";
import {MeemsFactory} from "../../src/MeemsFactory.sol";
import {MeemsHook} from "../../src/MeemsHook.sol";
import {MeemsVault} from "../../src/MeemsVault.sol";

/// @dev Quote asset with an issuer blocklist, like the large stablecoins.
contract QuoteMock is ERC20("Quote", "QUOTE") {
    mapping(address => bool) public blocked;

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setBlocked(address who, bool value) external {
        blocked[who] = value;
    }

    function _update(address from, address to, uint256 value) internal override {
        require(!blocked[to], "blocked");
        super._update(from, to, value);
    }
}

/// @notice A real PoolManager, the real factory and one launched market. Nothing under test is mocked.
/// Every suite runs twice, with the quote asset as currency0 and as currency1.
abstract contract MarketFixture is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    uint256 internal constant SUPPLY = 1_000_000_000e18;
    uint256 internal constant QUOTE_LIQUIDITY = 10_000e18;
    uint256 internal constant MIN_QUOTE = 5_000e18;
    uint40 internal constant DURATION = 1 hours;
    uint16 internal constant FEE_BPS = 100;
    uint256 internal constant BPS = 10_000;

    address internal funder = makeAddr("funder");
    address internal creator = makeAddr("creator");
    address internal treasury = makeAddr("treasury");
    address internal community = makeAddr("community");
    address internal attestor = makeAddr("attestor");
    address internal guardian = makeAddr("guardian");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    PoolManager internal manager;
    PoolSwapTest internal swapRouter;
    PoolModifyLiquidityTest internal liquidityRouter;
    PoolDonateTest internal donateRouter;
    QuoteMock internal quote;
    MeemsFactory internal factory;
    MeemsHook internal hook;

    MeemsVault internal vault;
    IERC20 internal token;
    PoolKey internal key;
    PoolId internal poolId;

    function quoteFirst() internal pure virtual returns (bool);

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        manager = new PoolManager(address(this));
        swapRouter = new PoolSwapTest(manager);
        liquidityRouter = new PoolModifyLiquidityTest(manager);
        donateRouter = new PoolDonateTest(manager);
        quote = new QuoteMock();

        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)));
        (, bytes32 salt) = HookMiner.mine(manager, predicted);
        factory = new MeemsFactory(manager, roles(), quotes(), salt);
        assertEq(address(factory), predicted, "factory prediction");
        hook = factory.hook();

        quote.mint(funder, 1_000_000e18);
        vm.prank(funder);
        quote.approve(address(factory), type(uint256).max);

        _adopt(launch(launchParams()));
        address[3] memory traders = [alice, bob, carol];
        for (uint256 i = 0; i < traders.length; i++) {
            quote.mint(traders[i], 1_000_000e18);
            vm.startPrank(traders[i]);
            quote.approve(address(swapRouter), type(uint256).max);
            token.approve(address(swapRouter), type(uint256).max);
            vm.stopPrank();
        }
    }

    function roles() internal view returns (MeemsFactory.Roles memory) {
        return MeemsFactory.Roles(treasury, community, attestor, guardian);
    }

    function quotes() internal view returns (MeemsFactory.QuoteAsset[] memory list) {
        list = new MeemsFactory.QuoteAsset[](1);
        list[0] = MeemsFactory.QuoteAsset(address(quote), MIN_QUOTE);
    }

    /// @dev Grinds the launch salt until the token sorts on the side this suite tests.
    function launchParams() internal view virtual returns (MeemsFactory.LaunchParams memory p) {
        p = MeemsFactory.LaunchParams({
            name: "Meme",
            symbol: "MEME",
            supply: SUPPLY,
            salt: 0,
            creator: creator,
            quote: address(quote),
            maxQuote: QUOTE_LIQUIDITY + 1 ether,
            liquidity: 0,
            sqrtPriceX96: 0,
            duration: DURATION,
            feeBps: FEE_BPS,
            startFeeBps: FEE_BPS,
            decayWindow: 0
        });
        (uint256 amount0, uint256 amount1) =
            quoteFirst() ? (QUOTE_LIQUIDITY, SUPPLY) : (SUPPLY, QUOTE_LIQUIDITY);
        p.sqrtPriceX96 = uint160(Math.sqrt(Math.mulDiv(amount1, 1 << 96, amount0)) << 48);
        p.liquidity = LiquidityAmounts.getLiquidityForAmounts(
            p.sqrtPriceX96,
            TickMath.getSqrtPriceAtTick(TickMath.minUsableTick(60)),
            TickMath.getSqrtPriceAtTick(TickMath.maxUsableTick(60)),
            amount0,
            amount1
        );
    }

    function launch(MeemsFactory.LaunchParams memory p) internal returns (MeemsVault) {
        address predicted = factory.predictToken(funder, p);
        // Also skips salts already used by an earlier launch in the same test.
        while ((address(quote) < predicted) != quoteFirst() || predicted.code.length != 0) {
            p.salt = bytes32(uint256(p.salt) + 1);
            predicted = factory.predictToken(funder, p);
        }
        vm.prank(funder);
        return factory.launch(p);
    }

    function _adopt(MeemsVault vault_) internal {
        vault = vault_;
        token = vault.token();
        key = vault.poolKey();
        poolId = key.toId();
    }

    // ------------------------------------------------------------------ actions

    /// @param amount The exact quote paid/received when the quote is the specified side, else the exact tokens.
    function swap(address who, bool buy, bool exactIn, uint256 amount) internal {
        IPoolManager.SwapParams memory params = swapParams(buy, exactIn, amount);
        vm.prank(who);
        swapRouter.swap(key, params, PoolSwapTest.TestSettings(false, false), "");
    }

    function swapParams(bool buy, bool exactIn, uint256 amount)
        internal
        pure
        returns (IPoolManager.SwapParams memory)
    {
        bool zeroForOne = buy == quoteFirst();
        return IPoolManager.SwapParams({
            zeroForOne: zeroForOne,
            amountSpecified: exactIn ? -int256(amount) : int256(amount),
            sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
        });
    }

    function settle() internal {
        vm.warp(vault.expiresAt());
        vault.settle();
    }

    // ------------------------------------------------------------------ assertions

    function ceilFee(uint256 gross, uint256 bps) internal pure returns (uint256) {
        return Math.mulDiv(gross, bps, BPS, Math.Rounding.Ceil);
    }

    function sqrtPrice() internal view returns (uint160 price) {
        (price,,,) = IPoolManager(address(manager)).getSlot0(poolId);
    }

    function positionLiquidity() internal view returns (uint128 liquidity) {
        (liquidity,,) = IPoolManager(address(manager))
            .getPositionInfo(
                poolId, address(vault), TickMath.minUsableTick(60), TickMath.maxUsableTick(60), bytes32(0)
            );
    }

    /// @dev v4 wraps a hook's revert with the hook address, the callback and the original reason.
    function hookError(bytes4 callback, bytes4 reason) internal view returns (bytes memory) {
        return abi.encodeWithSelector(
            CustomRevert.WrappedError.selector,
            address(hook),
            callback,
            abi.encodeWithSelector(reason),
            abi.encodeWithSelector(Hooks.HookCallFailed.selector)
        );
    }
}

/// @dev Four-leaf Merkle tree with sorted pairs, matching OpenZeppelin's MerkleProof.
library FourLeafTree {
    function root(bytes32[4] memory l) internal pure returns (bytes32) {
        return _pair(_pair(l[0], l[1]), _pair(l[2], l[3]));
    }

    function proof(bytes32[4] memory l, uint256 i) internal pure returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = l[i ^ 1];
        p[1] = i < 2 ? _pair(l[2], l[3]) : _pair(l[0], l[1]);
    }

    function _pair(bytes32 a, bytes32 b) private pure returns (bytes32) {
        return a < b ? keccak256(abi.encode(a, b)) : keccak256(abi.encode(b, a));
    }
}
