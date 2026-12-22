// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {MeemsFactory} from "../src/MeemsFactory.sol";
import {MeemsHook} from "../src/MeemsHook.sol";
import {MeemsVault} from "../src/MeemsVault.sol";
import {FeeMath} from "../src/libraries/FeeMath.sol";
import {FourLeafTree, MarketFixture} from "./utils/MarketFixture.sol";

abstract contract MeemsMarketTest is MarketFixture {
    using FourLeafTree for bytes32[4];

    // ------------------------------------------------------------------ launch

    function test_hookAddressCarriesTheDocumentedPermissionBits() public view {
        assertEq(uint160(address(hook)) & 0x3FFF, 0x2ACC);
    }

    function test_launchOpensTradingWithFrozenRulesAndLockedLiquidity() public view {
        MeemsHook.Market memory m = hook.marketOf(poolId);
        assertEq(m.vault, address(vault));
        assertEq(m.expiresAt, block.timestamp + DURATION);
        assertEq(m.expiresAt, vault.expiresAt());
        assertEq(m.quoteIsCurrency0, quoteFirst());
        assertEq(m.feeBps, FEE_BPS);
        assertEq(positionLiquidity(), vault.liquidity());
        assertEq(vault.funder(), funder);
    }

    function test_launchLeavesNoTokensOutsidePoolAndVaultAndRefundsUnspentQuote() public view {
        assertEq(token.totalSupply(), SUPPLY);
        assertEq(token.balanceOf(address(manager)) + token.balanceOf(address(vault)), SUPPLY);
        assertEq(quote.balanceOf(address(vault)), 0);
        assertEq(quote.balanceOf(address(factory)), 0);
        assertEq(quote.balanceOf(funder) + quote.balanceOf(address(manager)), 1_000_000e18);
        assertApproxEqRel(quote.balanceOf(address(manager)), QUOTE_LIQUIDITY, 1e9); // fixture price rounding
    }

    function test_launchRejectsParametersOutsideTheBounds() public {
        MeemsFactory.LaunchParams memory p = launchParams();
        p.duration = factory.MIN_DURATION() - 1;
        _expectLaunchRevert(p, MeemsFactory.InvalidDuration.selector);
        p.duration = factory.MAX_DURATION() + 1;
        _expectLaunchRevert(p, MeemsFactory.InvalidDuration.selector);

        p = launchParams();
        p.feeBps = 0;
        _expectLaunchRevert(p, MeemsFactory.InvalidFee.selector);
        p.feeBps = p.startFeeBps = factory.MAX_FEE_BPS() + 1;
        _expectLaunchRevert(p, MeemsFactory.InvalidFee.selector);
        p = launchParams();
        p.startFeeBps = factory.MAX_START_FEE_BPS() + 1;
        p.decayWindow = 60;
        _expectLaunchRevert(p, MeemsFactory.InvalidFee.selector);
        p.startFeeBps = 1_000;
        p.decayWindow = 0;
        _expectLaunchRevert(p, MeemsFactory.InvalidFee.selector);
        p.decayWindow = factory.MAX_DECAY_WINDOW() + 1;
        _expectLaunchRevert(p, MeemsFactory.InvalidFee.selector);

        p = launchParams();
        p.quote = makeAddr("unlisted");
        _expectLaunchRevert(p, MeemsFactory.QuoteNotAllowed.selector);
        p = launchParams();
        p.creator = address(0);
        _expectLaunchRevert(p, MeemsFactory.ZeroAddress.selector);
        p = launchParams();
        p.supply = uint256(type(uint96).max) + 1;
        _expectLaunchRevert(p, MeemsFactory.InvalidSupply.selector);
    }

    function test_launchRejectsQuoteLiquidityBelowTheMinimum() public {
        MeemsFactory.LaunchParams memory p = launchParams();
        p.liquidity /= 3;
        p.salt = keccak256("below minimum");
        while ((address(quote) < factory.predictToken(funder, p)) != quoteFirst()) {
            p.salt = keccak256(abi.encode(p.salt));
        }
        vm.prank(funder);
        vm.expectRevert(MeemsFactory.InsufficientLiquidity.selector);
        factory.launch(p);
    }

    function test_constructorRequiresSeparateAttestorAndGuardian() public {
        MeemsFactory.Roles memory r = roles();
        r.guardian = r.attestor;
        vm.expectRevert(MeemsFactory.RolesNotSeparated.selector);
        new MeemsFactory(manager, r, quotes(), 0);
    }

    // ------------------------------------------------------------------ access control

    function test_onlyTheFactoryCanCreateAPoolWithTheHook() public {
        PoolKey memory other = key;
        other.tickSpacing = 10;
        vm.expectRevert(hookError(IHooks.beforeInitialize.selector, MeemsHook.OnlyFactory.selector));
        manager.initialize(other, TickMath.getSqrtPriceAtTick(0));
    }

    function test_onlyTheFactoryCanRegisterOrProvision() public {
        MeemsHook.Market memory m = hook.marketOf(poolId);
        vm.expectRevert(MeemsHook.OnlyFactory.selector);
        hook.register(key, m);
        vm.expectRevert(MeemsVault.OnlyFactory.selector);
        vault.provision(1);
        vm.startPrank(address(factory));
        vm.expectRevert(MeemsHook.AlreadyRegistered.selector);
        hook.register(key, m);
        vm.expectRevert(MeemsVault.AlreadyProvisioned.selector);
        vault.provision(1);
        vm.stopPrank();
    }

    function test_hookAndVaultCallbacksRejectCallersOtherThanThePoolManager() public {
        IPoolManager.SwapParams memory params = swapParams(true, true, 1 ether);
        vm.expectRevert(MeemsHook.OnlyPoolManager.selector);
        hook.beforeSwap(alice, key, params, "");
        vm.expectRevert(MeemsHook.OnlyPoolManager.selector);
        hook.beforeInitialize(address(factory), key, 1);
        vm.expectRevert(MeemsVault.OnlyPoolManager.selector);
        vault.unlockCallback(abi.encode(int256(-1)));
    }

    function test_outsidersCannotAddLiquidity() public {
        vm.expectRevert(hookError(IHooks.beforeAddLiquidity.selector, MeemsHook.OnlyVault.selector));
        liquidityRouter.modifyLiquidity(key, _liquidityParams(1e18), "");
    }

    function test_outsidersCannotRemoveLiquidityEvenAfterExpiry() public {
        vm.warp(vault.expiresAt());
        vm.expectRevert(hookError(IHooks.beforeRemoveLiquidity.selector, MeemsHook.OnlyVault.selector));
        liquidityRouter.modifyLiquidity(key, _liquidityParams(-1e18), "");
    }

    /// @dev Strongest form of the lock: even a call made *as the vault* is refused by the pool.
    function testFuzz_theVaultItselfCannotRemoveLiquidityBeforeExpiry(uint256 elapsed, uint128 amount)
        public
    {
        vm.warp(block.timestamp + bound(elapsed, 0, DURATION - 1));
        int256 delta = -int256(bound(uint256(amount), 0, vault.liquidity()));
        vm.prank(address(vault));
        vm.expectRevert(hookError(IHooks.beforeRemoveLiquidity.selector, MeemsHook.MarketNotExpired.selector));
        manager.unlock(abi.encode(delta));
    }

    // ------------------------------------------------------------------ expiry

    function test_swapsSucceedOneSecondBeforeExpiryAndRevertFromExpiryOn() public {
        swap(alice, true, true, 100 ether);
        vm.warp(vault.expiresAt() - 1);
        for (uint256 mode = 0; mode < 4; mode++) {
            swap(alice, mode & 1 == 0, mode & 2 == 0, 1 ether);
        }
        uint256[3] memory offsets = [uint256(0), 1, 365 days];
        for (uint256 i = 0; i < offsets.length; i++) {
            vm.warp(uint256(vault.expiresAt()) + offsets[i]);
            for (uint256 mode = 0; mode < 4; mode++) {
                IPoolManager.SwapParams memory params = swapParams(mode & 1 == 0, mode & 2 == 0, 1 ether);
                vm.prank(alice);
                vm.expectRevert(hookError(IHooks.beforeSwap.selector, MeemsHook.MarketExpired.selector));
                swapRouter.swap(key, params, PoolSwapTest.TestSettings(false, false), "");
            }
        }
    }

    function test_swapsStayClosedAfterSettlement() public {
        settle();
        IPoolManager.SwapParams memory params = swapParams(true, true, 1 ether);
        vm.prank(alice);
        vm.expectRevert(hookError(IHooks.beforeSwap.selector, MeemsHook.MarketExpired.selector));
        swapRouter.swap(key, params, PoolSwapTest.TestSettings(false, false), "");
    }

    // ------------------------------------------------------------------ fees

    function testFuzz_buyExactQuoteInPaysTheFeeInQuote(uint256 amount) public {
        amount = bound(amount, 1, 500_000 ether);
        uint256 before = quote.balanceOf(alice);
        swap(alice, true, true, amount);
        assertEq(before - quote.balanceOf(alice), amount, "pays exactly the input");
        _assertFee(ceilFee(amount, FEE_BPS));
    }

    function testFuzz_buyExactTokensOutPaysTheSameRateInQuote(uint256 tokens) public {
        tokens = bound(tokens, 1, (SUPPLY * 9) / 10);
        uint256 before = quote.balanceOf(alice);
        swap(alice, true, false, tokens);
        assertEq(token.balanceOf(alice), tokens, "receives exactly the output");
        _assertFee(ceilFee(before - quote.balanceOf(alice), FEE_BPS));
    }

    function testFuzz_sellExactTokensInPaysTheFeeInQuote(uint256 tokens) public {
        _giveTokens();
        tokens = bound(tokens, 1, token.balanceOf(alice));
        uint256 tokensBefore = token.balanceOf(alice);
        uint256 quoteBefore = quote.balanceOf(alice);
        uint256 feesBefore = vault.accruedFees();
        swap(alice, false, true, tokens);
        assertEq(tokensBefore - token.balanceOf(alice), tokens, "sells exactly the input");
        uint256 fee = vault.accruedFees() - feesBefore;
        assertEq(fee, ceilFee(quote.balanceOf(alice) - quoteBefore + fee, FEE_BPS));
        _assertNoTokenFee();
    }

    function testFuzz_sellExactQuoteOutPaysTheSameRateInQuote(uint256 amount) public {
        _giveTokens();
        amount = bound(amount, 1, 1_500 ether);
        uint256 quoteBefore = quote.balanceOf(alice);
        uint256 feesBefore = vault.accruedFees();
        swap(alice, false, false, amount);
        assertEq(quote.balanceOf(alice) - quoteBefore, amount, "receives exactly the output");
        uint256 fee = vault.accruedFees() - feesBefore;
        assertEq(fee, ceilFee(amount + fee, FEE_BPS));
        _assertNoTokenFee();
    }

    function test_quoteSpecifiedSwapRevertsWhenThePoolCannotFillIt() public {
        IPoolManager.SwapParams memory params = swapParams(true, true, 1_000 ether);
        int24 nudge = params.zeroForOne ? int24(-10) : int24(10);
        params.sqrtPriceLimitX96 =
            TickMath.getSqrtPriceAtTick(TickMath.getTickAtSqrtPrice(sqrtPrice()) + nudge);
        vm.prank(alice);
        vm.expectRevert(hookError(IHooks.afterSwap.selector, MeemsHook.PartialFill.selector));
        swapRouter.swap(key, params, PoolSwapTest.TestSettings(false, false), "");
    }

    function test_tokenSpecifiedPartialFillPaysTheFeeOnlyOnWhatWasFilled() public {
        IPoolManager.SwapParams memory params = swapParams(true, false, SUPPLY / 10);
        int24 nudge = params.zeroForOne ? int24(-10) : int24(10);
        params.sqrtPriceLimitX96 =
            TickMath.getSqrtPriceAtTick(TickMath.getTickAtSqrtPrice(sqrtPrice()) + nudge);
        uint256 before = quote.balanceOf(alice);
        vm.prank(alice);
        swapRouter.swap(key, params, PoolSwapTest.TestSettings(false, false), "");
        assertLt(token.balanceOf(alice), SUPPLY / 10);
        _assertFee(ceilFee(before - quote.balanceOf(alice), FEE_BPS));
    }

    function test_feeStaysExactWhenUniswapTurnsOnItsProtocolFee() public {
        manager.setProtocolFeeController(address(this));
        manager.setProtocolFee(key, (uint24(1000) << 12) | 1000);
        testFuzz_buyExactQuoteInPaysTheFeeInQuote(100 ether);
        uint256 before = vault.accruedFees();
        uint256 quoteBefore = quote.balanceOf(alice);
        swap(alice, false, false, 10 ether);
        uint256 fee = vault.accruedFees() - before;
        assertEq(quote.balanceOf(alice) - quoteBefore, 10 ether);
        assertEq(fee, ceilFee(10 ether + fee, FEE_BPS));
    }

    function test_antiSnipeFeeDecaysLinearlyToTheBaseFee() public {
        MeemsFactory.LaunchParams memory p = launchParams();
        p.startFeeBps = 2_000;
        p.decayWindow = 100;
        _adopt(launch(p));
        uint256 start = block.timestamp;
        uint256[5] memory elapsed = [uint256(0), 50, 99, 100, 101];
        uint256[5] memory expected = [uint256(2_000), 1_050, 119, 100, 100];
        for (uint256 i = 0; i < elapsed.length; i++) {
            vm.warp(start + elapsed[i]);
            assertEq(hook.currentFeeBps(poolId), expected[i]);
            uint256 before = vault.accruedFees();
            swap(alice, true, true, 10 ether);
            assertEq(vault.accruedFees() - before, ceilFee(10 ether, expected[i]));
        }
    }

    function testFuzz_splitSumsToTheAmountAndDustGoesToTreasury(uint128 amount) public pure {
        FeeMath.Split memory s = FeeMath.split(amount);
        assertEq(s.creator + s.survival + s.treasury + s.community, amount);
        assertEq(s.creator, uint256(amount) * 50 / 100);
        assertEq(s.survival, uint256(amount) * 25 / 100);
        assertEq(s.community, uint256(amount) * 10 / 100);
        assertGe(s.treasury, uint256(amount) * 15 / 100);
        assertLe(s.treasury, uint256(amount) * 15 / 100 + 3);
    }

    // ------------------------------------------------------------------ settlement

    function test_settleRevertsBeforeExpiry() public {
        vm.warp(vault.expiresAt() - 1);
        vm.expectRevert(MeemsVault.NotExpired.selector);
        vault.settle();
    }

    function testFuzz_settlePaysPrincipalToTheFunderAndFeesToTheRoutes(uint96 buyAmount, uint96 sellShare)
        public
    {
        swap(alice, true, true, bound(buyAmount, 1, 100_000 ether));
        uint256 sale = (token.balanceOf(alice) * bound(sellShare, 0, 100)) / 100;
        if (sale != 0) swap(alice, false, true, sale);

        uint256 fees = vault.accruedFees();
        uint256 poolQuote = quote.balanceOf(address(manager)) - fees;
        uint256 funderBefore = quote.balanceOf(funder);
        vm.warp(vault.expiresAt());
        vm.prank(bob); // permissionless
        vault.settle();

        FeeMath.Split memory s = FeeMath.split(fees);
        assertEq(vault.feesCollected(), fees);
        assertEq(quote.balanceOf(creator), s.creator);
        assertEq(quote.balanceOf(treasury), s.treasury);
        assertEq(quote.balanceOf(community), s.community);
        assertEq(vault.survivalReserve(), s.survival);
        assertEq(quote.balanceOf(address(vault)), s.survival);
        assertEq(quote.balanceOf(funder) - funderBefore, vault.principalReturned());
        // Rounding always favours the pool: at most 2 wei each for the deposit, two swaps and the withdrawal.
        assertLe(vault.principalReturned(), poolQuote);
        assertLe(poolQuote - vault.principalReturned(), 8);
        assertEq(positionLiquidity(), 0);
        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(token.totalSupply(), SUPPLY, "settlement destroys no tokens");
    }

    function test_settleWorksExactlyOnce() public {
        swap(alice, true, true, 100 ether);
        settle();
        uint256 funderBalance = quote.balanceOf(funder);
        vm.expectRevert(MeemsVault.AlreadySettled.selector);
        vault.settle();
        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(MeemsVault.AlreadySettled.selector);
        vault.settle();
        assertEq(quote.balanceOf(funder), funderBalance);
    }

    function test_settleWorksWithNoTrades() public {
        settle();
        assertEq(vault.feesCollected(), 0);
        assertEq(vault.survivalReserve(), 0);
        assertApproxEqRel(vault.principalReturned(), QUOTE_LIQUIDITY, 1e9); // fixture price rounding
    }

    function test_donationsAreSplitAsFeesAndNeverCountedAsPrincipal() public {
        uint256 poolQuote = quote.balanceOf(address(manager));
        quote.mint(address(this), 8 ether);
        quote.approve(address(donateRouter), 8 ether);
        donateRouter.donate(key, quoteFirst() ? 8 ether : 0, quoteFirst() ? 0 : 8 ether, "");
        settle();
        assertApproxEqAbs(vault.feesCollected(), 8 ether, 1e4);
        assertApproxEqAbs(vault.principalReturned(), poolQuote, 2);
    }

    function test_aBlockedDestinationCannotBlockSettlementAndIsPaidLater() public {
        swap(alice, true, true, 100 ether);
        quote.setBlocked(funder, true);
        quote.setBlocked(creator, true);
        settle();
        uint256 principal = vault.principalReturned();
        assertEq(vault.owed(MeemsVault.Route.Funder), principal);
        assertEq(vault.owed(MeemsVault.Route.Creator), 0.5 ether);
        assertEq(quote.balanceOf(treasury), 0.15 ether);

        vault.release(MeemsVault.Route.Funder); // still blocked: stays owed
        assertEq(vault.owed(MeemsVault.Route.Funder), principal);
        quote.setBlocked(funder, false);
        uint256 before = quote.balanceOf(funder);
        vault.release(MeemsVault.Route.Funder);
        assertEq(quote.balanceOf(funder) - before, principal);
        vm.expectRevert(MeemsVault.NothingOwed.selector);
        vault.release(MeemsVault.Route.Funder);
    }

    // ------------------------------------------------------------------ survival claims

    function test_rootLifecycleIsRestrictedToItsRolesAndWindow() public {
        bytes32 root = keccak256("root");
        vm.prank(attestor);
        vm.expectRevert(MeemsVault.NotSettled.selector);
        vault.proposeRoot(root, 0);
        settle();
        vm.expectRevert(MeemsVault.OnlyAttestor.selector);
        vault.proposeRoot(root, 0);
        vm.startPrank(attestor);
        vm.expectRevert(MeemsVault.EmptyRoot.selector);
        vault.proposeRoot(0, 0);
        vault.proposeRoot(root, 0);
        vm.expectRevert(MeemsVault.RootAlreadyProposed.selector);
        vault.proposeRoot(root, 0);
        vm.expectRevert(MeemsVault.OnlyGuardian.selector);
        vault.vetoRoot();
        vm.stopPrank();

        vm.warp(vault.claimableFrom() - 1);
        vm.prank(guardian);
        vault.vetoRoot();
        assertEq(vault.merkleRoot(), 0);

        vm.prank(attestor);
        vault.proposeRoot(root, 0);
        vm.warp(vault.claimableFrom());
        vm.prank(guardian);
        vm.expectRevert(MeemsVault.NoVetoableRoot.selector);
        vault.vetoRoot();
    }

    function test_claimsPayOnceAfterTheWindowAndOnlyTheAttestedAccount() public {
        (bytes32[4] memory leaves, uint256 reserve) = _settleWithRoot(40, 60);
        bytes32[] memory proof = leaves.proof(0);
        uint256 amount = (reserve * 40) / 100;

        vm.warp(vault.claimableFrom() - 1);
        vm.expectRevert(MeemsVault.RootNotClaimable.selector);
        vault.claim(alice, amount, proof);
        vm.warp(vault.claimableFrom());
        vm.expectRevert(MeemsVault.InvalidProof.selector);
        vault.claim(alice, amount + 1, proof);
        vm.expectRevert(MeemsVault.InvalidProof.selector);
        vault.claim(carol, amount, proof);

        uint256 before = quote.balanceOf(alice);
        vm.prank(bob); // anyone may submit
        vault.claim(alice, amount, proof);
        assertEq(quote.balanceOf(alice) - before, amount);
        vm.expectRevert(MeemsVault.AlreadyClaimed.selector);
        vault.claim(alice, amount, proof);
        assertEq(vault.survivalPaid() + vault.survivalReserve(), reserve);
    }

    function test_anOverAllocatedRootCannotPayMoreThanTheReserve() public {
        quote.setBlocked(creator, true); // leaves the creator's share in the vault as bait
        (bytes32[4] memory leaves, uint256 reserve) = _settleWithRoot(70, 70);
        vm.warp(vault.claimableFrom());
        vault.claim(alice, (reserve * 70) / 100, leaves.proof(0));
        bytes32[] memory proof = leaves.proof(1);
        vm.expectRevert(MeemsVault.ExceedsReserve.selector);
        vault.claim(bob, (reserve * 70) / 100, proof);
        assertEq(
            quote.balanceOf(address(vault)), vault.owed(MeemsVault.Route.Creator) + vault.survivalReserve()
        );
    }

    function test_theCreatorCannotClaimEvenWithAValidLeaf() public {
        (bytes32[4] memory leaves,) = _settleWithRoot(40, 60);
        vm.warp(vault.claimableFrom());
        bytes32[] memory proof = leaves.proof(2);
        vm.expectRevert(MeemsVault.CreatorExcluded.selector);
        vault.claim(creator, 1, proof);
    }

    function test_aLeafFromOneMarketIsInvalidInAnother() public {
        bytes32 here = vault.leafOf(alice, 1);
        MeemsVault other = launch(launchParams());
        assertTrue(address(other) != address(vault));
        assertTrue(other.leafOf(alice, 1) != here);
    }

    // ------------------------------------------------------------------ helpers

    function _expectLaunchRevert(MeemsFactory.LaunchParams memory p, bytes4 reason) private {
        vm.prank(funder);
        vm.expectRevert(reason);
        factory.launch(p);
    }

    function _liquidityParams(int256 delta) private pure returns (IPoolManager.ModifyLiquidityParams memory) {
        return IPoolManager.ModifyLiquidityParams({
            tickLower: TickMath.minUsableTick(60),
            tickUpper: TickMath.maxUsableTick(60),
            liquidityDelta: delta,
            salt: 0
        });
    }

    function _giveTokens() private {
        swap(alice, true, true, 5_000 ether);
    }

    function _assertFee(uint256 expected) private view {
        assertEq(vault.accruedFees(), expected, "fee");
        _assertNoTokenFee();
    }

    function _assertNoTokenFee() private view {
        assertEq(manager.balanceOf(address(vault), uint160(address(token))), 0, "no fee in the token");
        assertEq(quote.balanceOf(address(hook)), 0, "the hook never holds funds");
    }

    /// @dev Root over: alice x%, bob y% of the reserve, creator 1 unit, carol 0.
    function _settleWithRoot(uint256 alicePct, uint256 bobPct)
        private
        returns (bytes32[4] memory leaves, uint256 reserve)
    {
        swap(alice, true, true, 1_000 ether);
        settle();
        reserve = vault.survivalReserve();
        leaves[0] = vault.leafOf(alice, (reserve * alicePct) / 100);
        leaves[1] = vault.leafOf(bob, (reserve * bobPct) / 100);
        leaves[2] = vault.leafOf(creator, 1);
        leaves[3] = vault.leafOf(carol, 0);
        vm.prank(attestor);
        vault.proposeRoot(leaves.root(), keccak256("dataset"));
    }
}

contract MeemsMarketQuoteFirstTest is MeemsMarketTest {
    function quoteFirst() internal pure override returns (bool) {
        return true;
    }
}

contract MeemsMarketTokenFirstTest is MeemsMarketTest {
    function quoteFirst() internal pure override returns (bool) {
        return false;
    }
}
