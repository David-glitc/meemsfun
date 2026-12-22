// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

/// @title FeeMath
/// @notice Integer fee arithmetic shared by the hook and the vault.
/// @dev The fee rate always applies to the *gross quote leg* of a trade: everything the buyer pays, or
/// everything the pool pays out on a sale. That makes exact-in and exact-out charge the same rate.
library FeeMath {
    uint256 internal constant BPS = 10_000;

    // D3 (docs/08-open-decisions.md). Constants, so no market and no key can change them.
    uint256 internal constant CREATOR_BPS = 5_000;
    uint256 internal constant SURVIVAL_BPS = 2_500;
    uint256 internal constant TREASURY_BPS = 1_500;
    uint256 internal constant COMMUNITY_BPS = 1_000;

    struct Split {
        uint256 creator;
        uint256 survival;
        uint256 treasury;
        uint256 community;
    }

    /// @notice Fee when the gross quote amount is known. Rounds up.
    function feeOnGross(uint256 gross, uint256 feeBps) internal pure returns (uint256) {
        return _divUp(gross * feeBps, BPS);
    }

    /// @notice Fee when only the net quote amount is known, i.e. gross = net + fee. Rounds up.
    /// @dev `feeBps` is capped far below BPS by the factory, so the divisor cannot be zero.
    function feeOnNet(uint256 net, uint256 feeBps) internal pure returns (uint256) {
        return _divUp(net * feeBps, BPS - feeBps);
    }

    /// @notice Linear decay from `startBps` at launch to `baseBps` at `decayEndsAt`.
    function currentFeeBps(
        uint256 baseBps,
        uint256 startBps,
        uint256 startedAt,
        uint256 decayEndsAt,
        uint256 timestamp
    ) internal pure returns (uint256) {
        if (timestamp >= decayEndsAt) return baseBps;
        return baseBps + ((startBps - baseBps) * (decayEndsAt - timestamp)) / (decayEndsAt - startedAt);
    }

    /// @notice Splits collected fees 50/25/15/10. Rounding dust goes to the treasury, so the parts sum to
    /// `amount` exactly (FeeConservation in docs/formal/MEEMS.tla).
    function split(uint256 amount) internal pure returns (Split memory s) {
        s.creator = (amount * CREATOR_BPS) / BPS;
        s.survival = (amount * SURVIVAL_BPS) / BPS;
        s.community = (amount * COMMUNITY_BPS) / BPS;
        s.treasury = amount - s.creator - s.survival - s.community;
    }

    function _divUp(uint256 a, uint256 b) private pure returns (uint256) {
        return a == 0 ? 0 : (a - 1) / b + 1;
    }
}
