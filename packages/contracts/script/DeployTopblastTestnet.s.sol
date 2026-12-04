// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Script } from "forge-std/Script.sol";
import { console2 } from "forge-std/console2.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { UpgradeableBeacon } from "@openzeppelin/contracts/proxy/beacon/UpgradeableBeacon.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { Hooks } from "@uniswap/v4-core/src/libraries/Hooks.sol";
import { HookMiner } from "@uniswap/v4-periphery/src/utils/HookMiner.sol";

import { TopBlastChainConfig } from "../src/TopBlastChainConfig.sol";
import { TopBlastCurve } from "../src/TopBlastCurve.sol";
import { TopBlastCurveDeployer } from "../src/TopBlastCurveDeployer.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastHook } from "../src/TopBlastHook.sol";
import { TopBlastIdentityRegistry } from "../src/TopBlastIdentityRegistry.sol";
import { TopBlastLaunchFactory } from "../src/TopBlastLaunchFactory.sol";
import {
    TopBlastProtectionPolicyRegistry
} from "../src/TopBlastProtectionPolicyRegistry.sol";
import { TopBlastQuoteRegistry } from "../src/TopBlastQuoteRegistry.sol";
import { TopBlastSwapRouter } from "../src/TopBlastSwapRouter.sol";
import { TopBlastTokenDeployer } from "../src/TopBlastTokenDeployer.sol";
import { TopBlastV4GraduationAdapter } from "../src/TopBlastV4GraduationAdapter.sol";
import { LaunchConfig } from "../src/libraries/TopBlastTypes.sol";

/// @notice Deploys and wires the Topblast core on a supported testnet: Robinhood Chain
/// Testnet (ETH) or Elysium Testnet (HYPE). Contracts are identical on both chains; only the
/// curve calibration and the buyback withdrawal cap differ (docs/adr/0003-elysium-multichain.md).
contract DeployTopblastTestnet is Script {
    uint256 private constant ROBINHOOD_TESTNET_CHAIN_ID = 46_630;
    uint256 private constant ELYSIUM_TESTNET_CHAIN_ID = 99_801;
    address private constant CREATE2_DEPLOYER =
        0x4e59b44847b379578588920cA78FbF26c0B4956C;
    bytes32 private constant PROTECTION_POLICY_ID = keccak256("TOPBLAST_TESTNET_PROTECTION_V1");

    struct ExternalConfiguration {
        address positionManager;
        address permit2;
        address poolManager;
        address treasury;
        address buybackOperator;
    }

    struct Deployment {
        TopBlastChainConfig chainConfig;
        TopBlastQuoteRegistry quoteRegistry;
        TopBlastProtectionPolicyRegistry protectionRegistry;
        TopBlastIdentityRegistry identityRegistry;
        TopBlastFeeVault feeVault;
        TopBlastCurve curveImplementation;
        UpgradeableBeacon curveBeacon;
        TopBlastTokenDeployer tokenDeployer;
        TopBlastCurveDeployer curveDeployer;
        TopBlastLaunchFactory factory;
        TopBlastHook hook;
        TopBlastV4GraduationAdapter graduationAdapter;
        TopBlastSwapRouter swapRouter;
    }

    function run() external returns (Deployment memory deployment) {
        require(
            block.chainid == ROBINHOOD_TESTNET_CHAIN_ID || block.chainid == ELYSIUM_TESTNET_CHAIN_ID,
            "Unsupported Topblast testnet"
        );

        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        ExternalConfiguration memory externalConfig = _externalConfiguration();
        _validateExternalConfiguration(externalConfig, deployer);

        vm.startBroadcast(deployerKey);
        deployment = _deployCore(deployer, externalConfig);
        _wireAndActivate(deployment, externalConfig);
        vm.stopBroadcast();

        _logDeployment(deployment, externalConfig);
    }

    function _deployCore(address deployer, ExternalConfiguration memory externalConfig)
        private
        returns (Deployment memory deployment)
    {
        deployment.chainConfig = new TopBlastChainConfig(
            deployer, externalConfig.treasury, _launchConfiguration()
        );
        deployment.quoteRegistry = new TopBlastQuoteRegistry(deployer);
        deployment.protectionRegistry = new TopBlastProtectionPolicyRegistry(deployer);
        deployment.identityRegistry = new TopBlastIdentityRegistry(deployer);
        address attester = vm.envOr("TOPBLAST_ATTESTER_ADDRESS", address(0));
        if (attester != address(0)) deployment.identityRegistry.setAttester(attester);

        TopBlastFeeVault feeVaultImplementation = new TopBlastFeeVault();
        deployment.feeVault = TopBlastFeeVault(
            payable(
                address(
                    new ERC1967Proxy(
                        address(feeVaultImplementation),
                        abi.encodeCall(
                            TopBlastFeeVault.initialize,
                            (deployer, externalConfig.treasury)
                        )
                    )
                )
            )
        );

        deployment.curveImplementation = new TopBlastCurve();
        deployment.curveBeacon = new UpgradeableBeacon(address(deployment.curveImplementation), deployer);
        deployment.tokenDeployer = new TopBlastTokenDeployer(deployer);
        deployment.curveDeployer =
            new TopBlastCurveDeployer(deployer, address(deployment.curveBeacon));

        TopBlastLaunchFactory factoryImplementation = new TopBlastLaunchFactory();
        deployment.factory = TopBlastLaunchFactory(
            payable(
                address(
                    new ERC1967Proxy(
                        address(factoryImplementation),
                        abi.encodeCall(
                            TopBlastLaunchFactory.initialize,
                            (
                                deployer,
                                address(deployment.chainConfig),
                                address(deployment.quoteRegistry),
                                address(deployment.protectionRegistry),
                                address(deployment.feeVault),
                                address(deployment.tokenDeployer),
                                address(deployment.curveDeployer)
                            )
                        )
                    )
                )
            )
        );

        deployment.hook = _deployHook(
            externalConfig.poolManager, address(deployment.factory), address(deployment.feeVault)
        );
        deployment.graduationAdapter = new TopBlastV4GraduationAdapter(
            address(deployment.factory),
            externalConfig.positionManager,
            externalConfig.permit2,
            address(deployment.hook),
            payable(externalConfig.treasury),
            0,
            60
        );
        deployment.swapRouter = new TopBlastSwapRouter(address(deployment.factory));
    }

    function _wireAndActivate(
        Deployment memory deployment,
        ExternalConfiguration memory externalConfig
    ) private {
        deployment.tokenDeployer.bindFactory(address(deployment.factory));
        deployment.curveDeployer.bindFactory(address(deployment.factory));
        deployment.feeVault.setFactory(address(deployment.factory));
        deployment.feeVault.setHook(address(deployment.hook));
        deployment.feeVault.setBuybackOperator(externalConfig.buybackOperator, _buybackWithdrawalCap());
        deployment.factory.setGraduationAdapter(address(deployment.graduationAdapter));
        deployment.factory.setSwapRouter(address(deployment.swapRouter));
        deployment.quoteRegistry.setQuote(address(0), true);
        deployment.protectionRegistry.setPolicy(
            PROTECTION_POLICY_ID,
            TopBlastProtectionPolicyRegistry.PolicyRecord({
                windowSeconds: 300,
                initialTaxBps: 2_000,
                maxBuyBpsPerTransaction: 100,
                maxBuyBpsPerAddress: 200,
                enabled: true
            })
        );
        deployment.protectionRegistry.setActivePolicy(PROTECTION_POLICY_ID);
        deployment.factory.activate();
        require(
            deployment.factory.wiringStatus() == deployment.factory.REQUIRED_WIRING(),
            "Incomplete factory wiring"
        );
    }

    function _deployHook(address poolManager, address factory, address feeVault)
        private
        returns (TopBlastHook hook)
    {
        bytes memory constructorArguments =
            abi.encode(IPoolManager(poolManager), factory, feeVault);
        (address predicted, bytes32 salt) = HookMiner.find(
            CREATE2_DEPLOYER,
            _hookFlags(),
            type(TopBlastHook).creationCode,
            constructorArguments
        );
        hook = new TopBlastHook{ salt: salt }(IPoolManager(poolManager), factory, feeVault);
        require(address(hook) == predicted, "Hook address mismatch");
    }

    function _externalConfiguration()
        private
        view
        returns (ExternalConfiguration memory configuration)
    {
        configuration = ExternalConfiguration({
            positionManager: vm.envAddress("TOPBLAST_V4_POSITION_MANAGER"),
            permit2: vm.envAddress("TOPBLAST_V4_PERMIT2"),
            poolManager: vm.envAddress("TOPBLAST_V4_POOL_MANAGER"),
            treasury: vm.envAddress("TOPBLAST_TREASURY_ADDRESS"),
            buybackOperator: vm.envAddress("TOPBLAST_BUYBACK_OPERATOR_ADDRESS")
        });
    }

    function _validateExternalConfiguration(
        ExternalConfiguration memory configuration,
        address deployer
    ) private view {
        require(deployer.balance > 0, "Deployer has no native testnet balance");
        require(configuration.treasury != address(0), "Treasury is zero");
        require(configuration.buybackOperator != address(0), "Buyback operator is zero");
        require(configuration.poolManager.code.length > 0, "PoolManager has no code");
        require(configuration.positionManager.code.length > 0, "PositionManager has no code");
        require(configuration.permit2.code.length > 0, "Permit2 has no code");
        require(CREATE2_DEPLOYER.code.length > 0, "CREATE2 deployer has no code");
    }

    /// @dev Robinhood testnet: 0.1 ETH threshold, 0.04 ETH virtual reserve (ADR-0002).
    /// Elysium testnet: 3 HYPE threshold, 1.2 HYPE virtual reserve (ADR-0003). Both keep the
    /// virtual reserve at 40% of the threshold.
    function _launchConfiguration() private view returns (LaunchConfig memory) {
        bool elysium = block.chainid == ELYSIUM_TESTNET_CHAIN_ID;
        return LaunchConfig({
            graduationThresholdNative: elysium ? 3 ether : 0.1 ether,
            virtualNativeReserve: elysium ? 1.2 ether : 0.04 ether,
            virtualTokenReserve: 1_000_000_000 ether,
            sniperTaxStartBps: 2_000,
            sniperTaxDecaySeconds: 300,
            maxWalletBps: 200,
            maxWalletWindowSeconds: 300,
            launchFeeNative: 0
        });
    }

    /// @dev Roughly the same dollar value per withdrawal on both chains: 0.01 ETH or 0.3 HYPE.
    function _buybackWithdrawalCap() private view returns (uint256) {
        return block.chainid == ELYSIUM_TESTNET_CHAIN_ID ? 0.3 ether : 0.01 ether;
    }

    function _hookFlags() private pure returns (uint160) {
        return Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
    }

    function _logDeployment(
        Deployment memory deployment,
        ExternalConfiguration memory externalConfig
    ) private view {
        console2.log("Topblast testnet bootstrap deployed on chain", block.chainid);
        console2.log("ChainConfig", address(deployment.chainConfig));
        console2.log("QuoteRegistry", address(deployment.quoteRegistry));
        console2.log("ProtectionRegistry", address(deployment.protectionRegistry));
        console2.log("IdentityRegistry", address(deployment.identityRegistry));
        console2.log("FeeVault", address(deployment.feeVault));
        console2.log("CurveImplementation", address(deployment.curveImplementation));
        console2.log("CurveBeacon", address(deployment.curveBeacon));
        console2.log("TokenDeployer", address(deployment.tokenDeployer));
        console2.log("CurveDeployer", address(deployment.curveDeployer));
        console2.log("Factory", address(deployment.factory));
        console2.log("Hook", address(deployment.hook));
        console2.log("GraduationAdapter", address(deployment.graduationAdapter));
        console2.log("SwapRouter", address(deployment.swapRouter));
        console2.log("PoolManager", externalConfig.poolManager);
        console2.log("PositionManager", externalConfig.positionManager);
        console2.log("Permit2", externalConfig.permit2);
    }
}
