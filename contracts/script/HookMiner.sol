// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {MeemsHook} from "../src/MeemsHook.sol";

/// @title HookMiner
/// @notice Finds the CREATE2 salt that gives the hook an address ending in its permission bits.
/// @dev Off-chain helper for tests and the deploy script. About 16,384 attempts on average.
library HookMiner {
    uint160 internal constant FLAGS = Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_ADD_LIQUIDITY_FLAG
        | Hooks.BEFORE_REMOVE_LIQUIDITY_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
        | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;

    error SaltNotFound();

    function mine(IPoolManager poolManager, address factory)
        internal
        pure
        returns (address hook, bytes32 salt)
    {
        bytes32 initCodeHash =
            keccak256(abi.encodePacked(type(MeemsHook).creationCode, abi.encode(poolManager, factory)));
        for (uint256 i = 0; i < 500_000; i++) {
            salt = bytes32(i);
            hook = compute(factory, salt, initCodeHash);
            if (uint160(hook) & Hooks.ALL_HOOK_MASK == FLAGS) return (hook, salt);
        }
        revert SaltNotFound();
    }

    /// @dev Scratch-space CREATE2 hash, so half a million attempts do not expand memory.
    function compute(address deployer, bytes32 salt, bytes32 initCodeHash)
        internal
        pure
        returns (address hook)
    {
        assembly ("memory-safe") {
            let ptr := mload(0x40)
            mstore(ptr, or(shl(248, 0xff), shl(88, deployer)))
            mstore(add(ptr, 0x15), salt)
            mstore(add(ptr, 0x35), initCodeHash)
            hook := and(keccak256(ptr, 0x55), 0xffffffffffffffffffffffffffffffffffffffff)
        }
    }
}
