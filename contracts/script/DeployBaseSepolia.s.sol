// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {MeemsFactory} from "../src/MeemsFactory.sol";
import {HookMiner} from "./HookMiner.sol";

/// @notice Deploys the factory and its hook to Base Sepolia. NOT YET BROADCAST. Testnet only.
/// @dev Refuses every other chain. Takes no private key: the signer comes from the forge command line.
contract DeployBaseSepolia is Script {
    uint256 internal constant BASE_SEPOLIA = 84532;
    /// @dev From docs/09-evm-v4-hook.md. Re-check against Uniswap's deployments page before use.
    address internal constant POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;

    function run() external returns (MeemsFactory factory) {
        require(block.chainid == BASE_SEPOLIA, "Base Sepolia only");

        MeemsFactory.Roles memory roles = MeemsFactory.Roles({
            treasury: vm.envAddress("MEEMS_TREASURY"),
            community: vm.envAddress("MEEMS_COMMUNITY"),
            attestor: vm.envAddress("MEEMS_ATTESTOR"),
            guardian: vm.envAddress("MEEMS_GUARDIAN")
        });
        MeemsFactory.QuoteAsset[] memory quotes = new MeemsFactory.QuoteAsset[](1);
        quotes[0] = MeemsFactory.QuoteAsset({
            asset: vm.envAddress("MEEMS_QUOTE"), minLiquidity: vm.envUint("MEEMS_MIN_LIQUIDITY")
        });

        // The factory creates the hook, so the salt is mined against the factory's future address.
        address predicted = vm.computeCreateAddress(msg.sender, vm.getNonce(msg.sender));
        (address hook, bytes32 salt) = HookMiner.mine(IPoolManager(POOL_MANAGER), predicted);

        vm.startBroadcast();
        factory = new MeemsFactory(IPoolManager(POOL_MANAGER), roles, quotes, salt);
        vm.stopBroadcast();

        require(address(factory) == predicted && address(factory.hook()) == hook, "address prediction failed");
        console2.log("factory", address(factory));
        console2.log("hook", hook);
    }
}
