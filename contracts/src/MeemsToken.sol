// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MeemsToken
/// @notice Plain ERC-20 with a fixed supply. No owner, no minting, no transfer tax, no transfer hook.
/// @dev The token outlives its market. Market expiry does not destroy it, and anyone can open another pool.
contract MeemsToken is ERC20 {
    constructor(string memory name_, string memory symbol_, uint256 supply) ERC20(name_, symbol_) {
        _mint(msg.sender, supply);
    }
}
