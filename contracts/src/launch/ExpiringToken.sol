// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title ExpiringToken
/// @notice A fixed-supply meemcoin that stops moving at `expiresAt`. From then on every transfer reverts, so
/// it cannot trade on any exchange, here or elsewhere. The one exception is a transfer into `sink`, the
/// launcher that holds the locked pool position, so it can still collect the fees earned before zero.
/// @dev The token is not destroyed. Balances stay readable; they just cannot move.
contract ExpiringToken is ERC20 {
    uint40 public immutable expiresAt;
    address public immutable sink;

    error Expired();

    constructor(string memory name_, string memory symbol_, uint256 supply, uint40 expiresAt_)
        ERC20(name_, symbol_)
    {
        expiresAt = expiresAt_;
        sink = msg.sender;
        _mint(msg.sender, supply);
    }

    function expired() public view returns (bool) {
        return block.timestamp >= expiresAt;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (expired() && to != sink) revert Expired();
        super._update(from, to, value);
    }
}
