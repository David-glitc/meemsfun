// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {ExpiringToken} from "../../src/launch/ExpiringToken.sol";
import {MeemsLauncher} from "../../src/launch/MeemsLauncher.sol";
import {QuoteMock} from "../utils/MarketFixture.sol";

/// @notice A real PoolManager and the real launcher. Each suite runs with the quote as currency0 and currency1.
abstract contract LauncherTest is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    // About 0.0000001 quote per token.
    int24 internal constant START_TICK = -161_200;
    uint40 internal constant DURATION = 4 hours;
    uint16 internal constant CREATOR_BPS = 4_000;

    PoolManager internal manager;
    PoolSwapTest internal router;
    MeemsLauncher internal launcher;
    QuoteMock internal quote;
    ExpiringToken internal token;
    PoolKey internal key;

    address internal creator = makeAddr("creator");
    address internal treasury = makeAddr("treasury");
    address internal survival = makeAddr("survival");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    function quoteAddress() internal pure virtual returns (address);

    function setUp() public {
        vm.warp(1_800_000_000);
        manager = new PoolManager(address(this));
        router = new PoolSwapTest(manager);
        deployCodeTo("MarketFixture.sol:QuoteMock", quoteAddress());
        quote = QuoteMock(quoteAddress());
        address[] memory quotes = new address[](1);
        quotes[0] = address(quote);
        launcher = new MeemsLauncher(manager, treasury, survival, quotes);

        vm.prank(creator);
        token = launcher.launch(
            MeemsLauncher.LaunchParams({
                name: "Last Wick",
                symbol: "WICK",
                quote: address(quote),
                duration: DURATION,
                creatorShareBps: CREATOR_BPS,
                startTick: START_TICK
            })
        );
        key = launcher.poolKey(address(token));

        for (uint256 i = 0; i < 2; i++) {
            address who = i == 0 ? alice : bob;
            quote.mint(who, 1_000e18);
            vm.startPrank(who);
            quote.approve(address(router), type(uint256).max);
            token.approve(address(router), type(uint256).max);
            vm.stopPrank();
        }
    }

    function tokenIs0() internal view returns (bool) {
        return address(token) < address(quote);
    }

    function swap(address who, bool buy, uint256 amountIn) internal {
        bool zeroForOne = buy != tokenIs0();
        vm.prank(who);
        router.swap(
            key,
            IPoolManager.SwapParams({
                zeroForOne: zeroForOne,
                amountSpecified: -int256(amountIn),
                sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            }),
            PoolSwapTest.TestSettings(false, false),
            ""
        );
    }

    function assertIdentity() internal view {
        address t = address(token);
        assertEq(
            launcher.feesCollected(t),
            launcher.creatorFees(t) + launcher.treasuryFees(t) + launcher.survivalFees(t),
            "fees = creator + treasury + survival"
        );
    }

    function test_launch_puts_the_whole_supply_in_the_pool_and_none_with_anyone() public view {
        assertEq(token.totalSupply(), launcher.SUPPLY());
        assertEq(token.balanceOf(creator), 0);
        // Liquidity rounds down, which leaves a few wei more than the reserve behind, locked here.
        assertLe(token.balanceOf(address(launcher)), launcher.ROUNDING_RESERVE() + 1e9);
        (,,,, int24 lower, int24 upper, uint128 placed) = launcher.markets(address(token));
        (uint128 held,,) = IPoolManager(address(manager))
            .getPositionInfo(key.toId(), address(launcher), lower, upper, bytes32(0));
        assertGt(placed, 0);
        assertEq(held, placed, "the launcher owns the whole position");
        assertEq(address(key.hooks), address(0), "no hook");
    }

    function test_buy_and_sell_before_zero_then_fees_split_to_the_unit() public {
        swap(alice, true, 10e18);
        uint256 bag = token.balanceOf(alice);
        assertGt(bag, 0);
        swap(alice, false, bag / 2);
        swap(bob, true, 3e18);

        uint256 fees = launcher.collect(address(token));
        assertGt(fees, 0);
        assertIdentity();
        assertEq(launcher.owed(creator, address(quote)), fees * CREATOR_BPS / 10_000);
        assertEq(launcher.owed(treasury, address(quote)), fees * 2_000 / 10_000);

        vm.prank(creator);
        assertEq(launcher.withdraw(address(quote)), fees * CREATOR_BPS / 10_000);
        assertEq(quote.balanceOf(creator), fees * CREATOR_BPS / 10_000);
    }

    function test_at_zero_nothing_moves_anywhere() public {
        swap(alice, true, 10e18);
        uint256 bag = token.balanceOf(alice);
        vm.warp(block.timestamp + DURATION);

        // Not on this pool...
        vm.expectRevert();
        swap(alice, false, bag);
        vm.expectRevert();
        swap(bob, true, 1e18);
        // ...and not wallet to wallet, so no other pool or venue can trade it either.
        vm.prank(alice);
        vm.expectRevert(ExpiringToken.Expired.selector);
        token.transfer(bob, 1);
        assertEq(token.balanceOf(alice), bag, "balances stay readable");
    }

    function test_fees_earned_before_zero_can_still_be_collected_after() public {
        swap(alice, true, 10e18);
        uint128 liquidity = IPoolManager(address(manager)).getLiquidity(key.toId());
        vm.warp(block.timestamp + DURATION + 30 days);
        uint256 fees = launcher.collect(address(token));
        assertGt(fees, 0);
        assertIdentity();
        assertEq(
            IPoolManager(address(manager)).getLiquidity(key.toId()), liquidity, "the position never leaves"
        );
    }

    function test_refuses_bad_launches() public {
        MeemsLauncher.LaunchParams memory p = MeemsLauncher.LaunchParams({
            name: "X",
            symbol: "X",
            quote: makeAddr("other"),
            duration: DURATION,
            creatorShareBps: 0,
            startTick: START_TICK
        });
        vm.expectRevert(MeemsLauncher.QuoteNotAllowed.selector);
        launcher.launch(p);
        p.quote = address(quote);
        p.duration = 30 minutes;
        vm.expectRevert(MeemsLauncher.InvalidDuration.selector);
        launcher.launch(p);
        p.duration = DURATION;
        p.creatorShareBps = 6_001;
        vm.expectRevert(MeemsLauncher.InvalidShare.selector);
        launcher.launch(p);
        p.creatorShareBps = 0;
        p.startTick = START_TICK + 1;
        vm.expectRevert(MeemsLauncher.InvalidTick.selector);
        launcher.launch(p);
    }

    function testFuzz_fee_parts_always_add_up(uint256 a, uint256 b) public {
        a = bound(a, 1e15, 500e18);
        b = bound(b, 1e15, 500e18);
        swap(alice, true, a);
        swap(bob, true, b);
        swap(alice, false, token.balanceOf(alice));
        launcher.collect(address(token));
        assertIdentity();
        assertLe(
            launcher.owed(creator, address(quote)) + launcher.owed(treasury, address(quote))
                + launcher.owed(survival, address(quote)),
            quote.balanceOf(address(launcher))
        );
    }
}

contract LauncherQuoteFirst is LauncherTest {
    function quoteAddress() internal pure override returns (address) {
        return address(0x0000000000000000000000000000000000001000);
    }
}

contract LauncherQuoteSecond is LauncherTest {
    function quoteAddress() internal pure override returns (address) {
        return address(0xFFfFfFffFFfffFFfFFfFFFFFffFFFffffFfFFFfF);
    }
}
