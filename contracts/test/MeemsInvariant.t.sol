// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolDonateTest} from "v4-core/src/test/PoolDonateTest.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {MeemsFactory} from "../src/MeemsFactory.sol";
import {MeemsHook} from "../src/MeemsHook.sol";
import {MeemsVault} from "../src/MeemsVault.sol";
import {FeeMath} from "../src/libraries/FeeMath.sol";
import {FourLeafTree, MarketFixture, QuoteMock} from "./utils/MarketFixture.sol";

/// @notice Drives one market through random trades, time, premature and late calls, roots and claims.
/// @dev Forbidden calls are attempted on purpose. A forbidden call that succeeds sets a ghost flag.
contract MarketHandler is Test {
    using FourLeafTree for bytes32[4];

    PoolManager internal immutable manager;
    PoolSwapTest internal immutable router;
    PoolDonateTest internal immutable donor;
    MeemsVault internal immutable vault;
    QuoteMock internal immutable quote;
    IERC20 internal immutable token;
    bool internal immutable quoteFirst;
    address[4] internal actors; // the last one is the creator
    PoolKey internal key;

    // Ghost state, derived from user balances rather than from the contracts' own counters.
    uint256 public ghostFees;
    uint256 public ghostDonations;
    uint256 public ghostClaims;
    uint256 public operations;
    uint256 public settleCount;
    uint256 public settledAt;
    uint256 public lastSwapAt;
    bool public feeRateBroken;
    bool public swapAfterExpiry;
    bool public earlyWithdrawal;
    bool public settleBroken;
    bool public doubleClaim;
    bool public creatorClaimed;

    uint256[4] internal allocation;
    mapping(address => uint256) public claimedBy;

    constructor(
        PoolManager manager_,
        PoolSwapTest router_,
        PoolDonateTest donor_,
        MeemsVault vault_,
        address[4] memory actors_
    ) {
        manager = manager_;
        router = router_;
        donor = donor_;
        vault = vault_;
        actors = actors_;
        quote = QuoteMock(address(vault_.quote()));
        token = vault_.token();
        quoteFirst = vault_.quoteIsCurrency0();
        key = vault_.poolKey();
    }

    // -------------------------------------------------------------- trading

    function trade(uint256 actorSeed, uint256 mode, uint256 amountSeed) external {
        address who = actors[actorSeed % 4];
        bool buy = mode & 1 == 0;
        bool exactIn = mode & 2 == 0;

        if (block.timestamp >= vault.expiresAt()) {
            if (_trySwap(who, buy, exactIn, bound(amountSeed, 1, 1 ether))) swapAfterExpiry = true;
            return;
        }
        uint256 amount = _amount(who, buy, exactIn, amountSeed);
        if (amount == 0) return;

        uint256 quoteBefore = quote.balanceOf(who);
        uint256 feesBefore = vault.accruedFees();
        uint256 feeBps = MeemsHook(address(vault.hook())).currentFeeBps(key.toId());
        require(_trySwap(who, buy, exactIn, amount), "live swap must succeed");
        lastSwapAt = block.timestamp;
        operations++;

        uint256 fee = vault.accruedFees() - feesBefore;
        uint256 quoteAfter = quote.balanceOf(who);
        uint256 gross = buy ? quoteBefore - quoteAfter : quoteAfter - quoteBefore + fee;
        if (fee != (gross * feeBps + 9_999) / 10_000) feeRateBroken = true;
        ghostFees += fee;
    }

    function donate(uint256 seed) external {
        if (settleCount != 0) return; // no liquidity left to donate to
        uint256 amount = bound(seed, 1, 10 ether);
        quote.mint(address(this), amount);
        quote.approve(address(donor), amount);
        donor.donate(key, quoteFirst ? amount : 0, quoteFirst ? 0 : amount, "");
        ghostDonations += amount;
        operations++;
    }

    // -------------------------------------------------------------- time and lifecycle

    function wait_(uint256 seed) external {
        // Slow before settlement so runs spend time trading; fast afterwards so challenge windows elapse.
        vm.warp(block.timestamp + bound(seed, 1, settleCount == 0 ? 10 minutes : 1 days));
    }

    function settle() external {
        bool allowed = block.timestamp >= vault.expiresAt() && settleCount == 0;
        try vault.settle() {
            if (!allowed) settleBroken = true;
            settleCount++;
            settledAt = block.timestamp;
        } catch {
            if (allowed) settleBroken = true;
        }
    }

    /// @dev Acts as the vault itself, the only address the hook would ever accept.
    function withdrawEarly(uint256 seed) external {
        if (block.timestamp >= vault.expiresAt()) return;
        int256 delta = -int256(bound(seed, 0, vault.liquidity()));
        vm.prank(address(vault));
        try manager.unlock(abi.encode(delta)) {
            earlyWithdrawal = true;
        } catch {}
    }

    // -------------------------------------------------------------- survival rewards

    /// @dev The attestor may be wrong or malicious: allocations can exceed the reserve and include the creator.
    function proposeRoot(uint256[4] calldata seeds) external {
        if (settleCount == 0 || vault.merkleRoot() != bytes32(0)) return;
        for (uint256 i = 0; i < 4; i++) {
            allocation[i] = bound(seeds[i], 0, vault.survivalReserve());
        }
        bytes32 root = _leaves().root(); // before the prank, which the next external call consumes
        vm.prank(vault.attestor());
        vault.proposeRoot(root, 0);
    }

    function veto(uint256 seed) external {
        if (seed % 4 != 0 || vault.merkleRoot() == 0 || block.timestamp >= vault.claimableFrom()) return;
        vm.prank(vault.guardian());
        vault.vetoRoot();
    }

    function claim(uint256 actorSeed) external {
        uint256 i = actorSeed % 4;
        address who = actors[i];
        bool repeat = vault.claimed(who);
        uint256 before = quote.balanceOf(who);
        try vault.claim(who, allocation[i], _leaves().proof(i)) {
            if (repeat) doubleClaim = true;
            if (i == 3) creatorClaimed = true;
            uint256 received = quote.balanceOf(who) - before;
            claimedBy[who] += received;
            ghostClaims += received;
        } catch {}
    }

    function release(uint256 seed) external {
        MeemsVault.Route route = MeemsVault.Route(seed % 4);
        if (vault.owed(route) != 0) vault.release(route);
    }

    /// @dev Destinations block and unblock, as a stablecoin issuer might.
    function toggleBlocked(uint256 seed) external {
        address who = vault.destinationOf(MeemsVault.Route(seed % 3));
        if (who == actors[3]) return; // the creator also trades here
        quote.setBlocked(who, !quote.blocked(who));
    }

    // -------------------------------------------------------------- internals

    function _leaves() private view returns (bytes32[4] memory leaves) {
        for (uint256 i = 0; i < 4; i++) {
            leaves[i] = vault.leafOf(actors[i], allocation[i]);
        }
    }

    /// @dev Keeps trades within what the actor holds and the pool can fill, using x*y=k on current reserves.
    function _amount(address who, bool buy, bool exactIn, uint256 seed) private view returns (uint256) {
        uint256 tokenReserve = token.balanceOf(address(manager));
        uint256 quoteReserve = quote.balanceOf(address(manager)) - vault.accruedFees();
        if (buy) return bound(seed, 1, exactIn ? 5_000 ether : tokenReserve / 4);
        uint256 held = token.balanceOf(who);
        if (held == 0) return 0;
        if (exactIn) return bound(seed, 1, held);
        uint256 max = (quoteReserve * held) / (tokenReserve + held) / 2;
        return max == 0 ? 0 : bound(seed, 1, max);
    }

    function _trySwap(address who, bool buy, bool exactIn, uint256 amount) private returns (bool) {
        bool zeroForOne = buy == quoteFirst;
        IPoolManager.SwapParams memory params = IPoolManager.SwapParams({
            zeroForOne: zeroForOne,
            amountSpecified: exactIn ? -int256(amount) : int256(amount),
            sqrtPriceLimitX96: zeroForOne ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
        });
        vm.prank(who);
        try router.swap(key, params, PoolSwapTest.TestSettings(false, false), "") {
            return true;
        } catch {
            return false;
        }
    }
}

abstract contract MeemsInvariantTest is MarketFixture {
    MarketHandler internal handler;

    /// @dev The anti-snipe fee is on, so the decaying rate is under test as well.
    function launchParams() internal view override returns (MeemsFactory.LaunchParams memory p) {
        p = super.launchParams();
        p.startFeeBps = 2_000;
        p.decayWindow = 5 minutes;
    }

    function setUp() public override {
        super.setUp();
        address[4] memory actors = [alice, bob, carol, creator];
        quote.mint(creator, 1_000_000e18);
        vm.startPrank(creator);
        quote.approve(address(swapRouter), type(uint256).max);
        token.approve(address(swapRouter), type(uint256).max);
        vm.stopPrank();
        handler = new MarketHandler(manager, swapRouter, donateRouter, vault, actors);
        targetContract(address(handler));
    }

    /// FeeConservation: every collected unit sits in exactly one bucket, and the split is the committed one.
    function invariant_everyCollectedFeeUnitIsInExactlyOneBucket() public view {
        if (!vault.settled()) {
            assertEq(vault.accruedFees(), handler.ghostFees());
            assertEq(vault.feesCollected(), 0);
            return;
        }
        uint256 collected = vault.feesCollected();
        assertEq(
            collected,
            _total(MeemsVault.Route.Creator) + _total(MeemsVault.Route.Treasury)
                + _total(MeemsVault.Route.Community) + vault.survivalReserve() + vault.survivalPaid()
        );
        FeeMath.Split memory s = FeeMath.split(collected);
        assertEq(_total(MeemsVault.Route.Creator), s.creator);
        assertEq(_total(MeemsVault.Route.Treasury), s.treasury);
        assertEq(_total(MeemsVault.Route.Community), s.community);
        // Donations lose at most 2 wei each to v4's fee-growth rounding.
        uint256 observed = handler.ghostFees() + handler.ghostDonations();
        assertLe(collected, observed);
        assertLe(observed - collected, 2 * handler.operations());
    }

    function invariant_theFeeIsAlwaysTheCurrentRateOfTheGrossQuoteLeg() public view {
        assertFalse(handler.feeRateBroken());
        assertEq(manager.balanceOf(address(vault), uint160(address(token))), 0);
    }

    function invariant_noSwapSucceedsAtOrAfterExpiry() public view {
        assertFalse(handler.swapAfterExpiry());
        assertLt(handler.lastSwapAt(), vault.expiresAt());
    }

    function invariant_liquidityStaysLockedUntilSettlementAfterExpiry() public view {
        assertFalse(handler.earlyWithdrawal());
        assertEq(positionLiquidity(), vault.settled() ? 0 : vault.liquidity());
        if (vault.settled()) assertGe(handler.settledAt(), vault.expiresAt());
    }

    function invariant_settlementHappensAtMostOnceAndOnlyWhenAllowed() public view {
        assertFalse(handler.settleBroken());
        assertLe(handler.settleCount(), 1);
        assertEq(vault.settled(), handler.settleCount() == 1);
    }

    function invariant_claimsNeverExceedTheSurvivalReserveEvenWithABadRoot() public view {
        assertFalse(handler.doubleClaim());
        assertFalse(handler.creatorClaimed());
        assertEq(vault.survivalPaid(), handler.ghostClaims());
        assertEq(
            vault.survivalPaid() + vault.survivalReserve(), FeeMath.split(vault.feesCollected()).survival
        );
    }

    function invariant_theVaultHoldsExactlyWhatItOwes() public view {
        uint256 owed = vault.survivalReserve();
        for (uint256 i = 0; i < 4; i++) {
            owed += vault.owed(MeemsVault.Route(i));
        }
        assertEq(quote.balanceOf(address(vault)), owed);
    }

    /// Principal is the whole pool balance less rounding, so no fee was paid from it and none was kept back.
    function invariant_principalIsReturnedInFull() public view {
        if (!vault.settled()) return;
        assertEq(_total(MeemsVault.Route.Funder), vault.principalReturned());
        assertLe(quote.balanceOf(address(manager)), 2 * handler.operations() + 2);
    }

    function invariant_tokenSupplyIsFixed() public view {
        assertEq(token.totalSupply(), SUPPLY);
    }

    function _total(MeemsVault.Route route) private view returns (uint256) {
        return vault.owed(route) + vault.paid(route);
    }
}

contract MeemsInvariantQuoteFirstTest is MeemsInvariantTest {
    function quoteFirst() internal pure override returns (bool) {
        return true;
    }
}

contract MeemsInvariantTokenFirstTest is MeemsInvariantTest {
    function quoteFirst() internal pure override returns (bool) {
        return false;
    }
}
