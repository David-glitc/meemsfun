// SPDX-License-Identifier: UNLICENSED
pragma solidity 0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {MeemsLauncher} from "../src/launch/MeemsLauncher.sol";

/// @notice Deploys MeemsLauncher to Base Sepolia, with WETH and USDC as quote assets. Testnet only.
/// @dev Refuses every other chain. Takes no private key: the signer comes from the forge command line.
///   MEEMS_TREASURY=0x… MEEMS_SURVIVAL=0x… forge script script/DeployLauncherBaseSepolia.s.sol \
///     --rpc-url https://sepolia.base.org --account <keystore name> --broadcast
contract DeployLauncherBaseSepolia is Script {
    uint256 internal constant BASE_SEPOLIA = 84532;
    /// @dev Uniswap v4 on Base Sepolia, WETH on every OP Stack chain, and Circle's test USDC.
    address internal constant POOL_MANAGER = 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408;
    address internal constant WETH = 0x4200000000000000000000000000000000000006;
    address internal constant USDC = 0x036CbD53842c5426634e7929541eC2318f3dCF7e;

    function run() external returns (MeemsLauncher launcher) {
        require(block.chainid == BASE_SEPOLIA, "Base Sepolia only");
        require(
            POOL_MANAGER.code.length > 0 && WETH.code.length > 0 && USDC.code.length > 0, "missing contract"
        );
        address[] memory quotes = new address[](2);
        quotes[0] = WETH;
        quotes[1] = USDC;

        vm.startBroadcast();
        launcher = new MeemsLauncher(
            IPoolManager(POOL_MANAGER),
            vm.envAddress("MEEMS_TREASURY"),
            vm.envAddress("MEEMS_SURVIVAL"),
            quotes
        );
        vm.stopBroadcast();
        console2.log("launcher", address(launcher));
    }
}
