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
import { TopBlastProtectionPolicyRegistry } from "../src/TopBlastProtectionPolicyRegistry.sol";
import { TopBlastQuoteRegistry } from "../src/TopBlastQuoteRegistry.sol";
import { TopBlastSwapRouter } from "../src/TopBlastSwapRouter.sol";
import { TopBlastTokenDeployer } from "../src/TopBlastTokenDeployer.sol";
import { TopBlastV4GraduationAdapter } from "../src/TopBlastV4GraduationAdapter.sol";
import { LaunchConfig } from "../src/libraries/TopBlastTypes.sol";

interface ISafeSanity {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

interface ITimelockSanity {
    function getMinDelay() external view returns (uint256);
}

/// @notice Deploys and wires the Topblast core on Robinhood Chain mainnet (4663) or Elysium
/// mainnet (99901). Same wiring as the testnet bootstrap; the curve calibration, LP settings and
/// buyback cap come from .env.mainnet. Launches no tokens. Ownership is offered to the Safe (and
/// the curve beacon to the timelock) only when those addresses pass an on-chain sanity check;
/// otherwise the deployer stays owner and a warning is logged.
contract DeployTopblastMainnet is Script {
    uint256 private constant ROBINHOOD_MAINNET_CHAIN_ID = 4663;
    uint256 private constant ELYSIUM_MAINNET_CHAIN_ID = 99_901;
    address private constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    bytes32 private constant ROBINHOOD_PROTECTION_POLICY_ID =
        keccak256("TOPBLAST_MAINNET_PROTECTION_V1");
    bytes32 private constant ELYSIUM_PROTECTION_POLICY_ID =
        keccak256("TOPBLAST_ELYSIUM_MAINNET_PROTECTION_V1");

    struct ExternalConfiguration {
        address positionManager;
        address permit2;
        address poolManager;
        address treasury;
        address buybackOperator;
        address attester;
        address safe;
        address timelock;
        uint24 lpFee;
        int24 tickSpacing;
        uint256 buybackWithdrawalCap;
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
            block.chainid == ROBINHOOD_MAINNET_CHAIN_ID ||
                block.chainid == ELYSIUM_MAINNET_CHAIN_ID,
            "Robinhood (4663) or Elysium (99901) mainnet only"
        );

        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        ExternalConfiguration memory externalConfig = _externalConfiguration();
        LaunchConfig memory launchConfig = _launchConfiguration();
        _validate(externalConfig, launchConfig, deployer);
        bool handOffToSafe = _isSafe(externalConfig.safe);
        bool handOffBeaconToTimelock = handOffToSafe && _isTimelock(externalConfig.timelock);

        vm.startBroadcast(deployerKey);
        deployment = _deployCore(deployer, externalConfig, launchConfig);
        _wireAndActivate(deployment, externalConfig);
        _handOffOwnership(deployment, externalConfig, handOffToSafe, handOffBeaconToTimelock);
        vm.stopBroadcast();

        _logDeployment(deployment, externalConfig, launchConfig);
        _logOwnership(externalConfig, deployer, handOffToSafe, handOffBeaconToTimelock);
    }

    function _deployCore(
        address deployer,
        ExternalConfiguration memory externalConfig,
        LaunchConfig memory launchConfig
    ) private returns (Deployment memory deployment) {
        deployment.chainConfig = new TopBlastChainConfig(
            deployer, externalConfig.treasury, launchConfig
        );
        deployment.quoteRegistry = new TopBlastQuoteRegistry(deployer);
        deployment.protectionRegistry = new TopBlastProtectionPolicyRegistry(deployer);
        deployment.identityRegistry = new TopBlastIdentityRegistry(deployer);
        deployment.identityRegistry.setAttester(externalConfig.attester);

        TopBlastFeeVault feeVaultImplementation = new TopBlastFeeVault();
        deployment.feeVault = TopBlastFeeVault(
            payable(address(
                    new ERC1967Proxy(
                        address(feeVaultImplementation),
                        abi.encodeCall(
                            TopBlastFeeVault.initialize, (deployer, externalConfig.treasury)
                        )
                    )
                ))
        );

        deployment.curveImplementation = new TopBlastCurve();
        deployment.curveBeacon =
            new UpgradeableBeacon(address(deployment.curveImplementation), deployer);
        deployment.tokenDeployer = new TopBlastTokenDeployer(deployer);
        deployment.curveDeployer =
            new TopBlastCurveDeployer(deployer, address(deployment.curveBeacon));

        TopBlastLaunchFactory factoryImplementation = new TopBlastLaunchFactory();
        deployment.factory = TopBlastLaunchFactory(
            payable(address(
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
                ))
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
            externalConfig.lpFee,
            externalConfig.tickSpacing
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
        deployment.feeVault
            .setBuybackOperator(externalConfig.buybackOperator, externalConfig.buybackWithdrawalCap);
        deployment.factory.setGraduationAdapter(address(deployment.graduationAdapter));
        deployment.factory.setSwapRouter(address(deployment.swapRouter));
        deployment.quoteRegistry.setQuote(address(0), true);
        bytes32 policyId = block.chainid == ELYSIUM_MAINNET_CHAIN_ID
            ? ELYSIUM_PROTECTION_POLICY_ID
            : ROBINHOOD_PROTECTION_POLICY_ID;
        deployment.protectionRegistry
            .setPolicy(
                policyId,
                TopBlastProtectionPolicyRegistry.PolicyRecord({
                    windowSeconds: 300,
                    initialTaxBps: 2000,
                    maxBuyBpsPerTransaction: 100,
                    maxBuyBpsPerAddress: 200,
                    enabled: true
                })
            );
        deployment.protectionRegistry.setActivePolicy(policyId);
        deployment.factory.activate();
        require(
            deployment.factory.wiringStatus() == deployment.factory.REQUIRED_WIRING(),
            "Incomplete factory wiring"
        );
        require(
            address(deployment.graduationAdapter.hook()) == address(deployment.hook),
            "Adapter hook mismatch"
        );
    }

    /// @dev Ownable2Step contracts only nominate the Safe: it must call acceptOwnership() on
    /// each. The beacon (curve upgrades) is single-step and moves at once, to the timelock when
    /// one is configured and valid, otherwise to the Safe.
    function _handOffOwnership(
        Deployment memory deployment,
        ExternalConfiguration memory externalConfig,
        bool handOffToSafe,
        bool handOffBeaconToTimelock
    ) private {
        if (!handOffToSafe) return;
        address safe = externalConfig.safe;
        deployment.chainConfig.transferOwnership(safe);
        deployment.quoteRegistry.transferOwnership(safe);
        deployment.protectionRegistry.transferOwnership(safe);
        deployment.identityRegistry.transferOwnership(safe);
        deployment.feeVault.transferOwnership(safe);
        deployment.factory.transferOwnership(safe);
        deployment.curveBeacon
            .transferOwnership(handOffBeaconToTimelock ? externalConfig.timelock : safe);
    }

    function _deployHook(address poolManager, address factory, address feeVault)
        private
        returns (TopBlastHook hook)
    {
        bytes memory constructorArguments = abi.encode(IPoolManager(poolManager), factory, feeVault);
        (address predicted, bytes32 salt) = HookMiner.find(
            CREATE2_DEPLOYER, _hookFlags(), type(TopBlastHook).creationCode, constructorArguments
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
            buybackOperator: vm.envAddress("TOPBLAST_BUYBACK_OPERATOR_ADDRESS"),
            attester: vm.envAddress("TOPBLAST_ATTESTER_ADDRESS"),
            safe: vm.envOr("TOPBLAST_SAFE_ADDRESS", address(0)),
            timelock: vm.envOr("TOPBLAST_TIMELOCK_ADDRESS", address(0)),
            lpFee: uint24(vm.envUint("TOPBLAST_V4_LP_FEE")),
            tickSpacing: int24(vm.envInt("TOPBLAST_V4_TICK_SPACING")),
            buybackWithdrawalCap: vm.envUint("TOPBLAST_BUYBACK_WITHDRAWAL_CAP_WEI")
        });
    }

    /// @dev Robinhood mainnet calibration from env (0.62 ETH threshold, 0.248 ETH virtual
    /// reserve at launch); launch protections match the reviewed testnet settings.
    function _launchConfiguration() private view returns (LaunchConfig memory) {
        return LaunchConfig({
            graduationThresholdNative: vm.envUint("TOPBLAST_GRADUATION_THRESHOLD_WEI"),
            virtualNativeReserve: vm.envUint("TOPBLAST_VIRTUAL_NATIVE_RESERVE_WEI"),
            virtualTokenReserve: vm.envUint("TOPBLAST_VIRTUAL_TOKEN_RESERVE_WEI"),
            sniperTaxStartBps: 2000,
            sniperTaxDecaySeconds: 300,
            maxWalletBps: 200,
            maxWalletWindowSeconds: 300,
            launchFeeNative: 0
        });
    }

    function _validate(
        ExternalConfiguration memory configuration,
        LaunchConfig memory launchConfig,
        address deployer
    ) private view {
        require(deployer.balance > 0, "Deployer has no native balance");
        require(configuration.treasury != address(0), "Treasury is zero");
        require(configuration.buybackOperator != address(0), "Buyback operator is zero");
        require(configuration.attester != address(0), "Attester is zero");
        require(configuration.buybackWithdrawalCap > 0, "Buyback withdrawal cap is zero");
        require(configuration.tickSpacing > 0, "Tick spacing must be positive");
        require(configuration.lpFee <= 1_000_000, "LP fee out of range");
        require(configuration.poolManager.code.length > 0, "PoolManager has no code");
        require(configuration.positionManager.code.length > 0, "PositionManager has no code");
        require(configuration.permit2.code.length > 0, "Permit2 has no code");
        require(CREATE2_DEPLOYER.code.length > 0, "CREATE2 deployer has no code");
        require(launchConfig.graduationThresholdNative > 0, "Threshold is zero");
        require(launchConfig.virtualNativeReserve > 0, "Virtual native reserve is zero");
        require(launchConfig.virtualTokenReserve > 0, "Virtual token reserve is zero");
    }

    function _isSafe(address safe) private view returns (bool) {
        if (safe == address(0) || safe.code.length == 0) return false;
        try ISafeSanity(safe).getThreshold() returns (uint256 threshold) {
            if (threshold == 0) return false;
            try ISafeSanity(safe).getOwners() returns (address[] memory owners) {
                return owners.length >= threshold;
            } catch {
                return false;
            }
        } catch {
            return false;
        }
    }

    function _isTimelock(address timelock) private view returns (bool) {
        if (timelock == address(0) || timelock.code.length == 0) return false;
        try ITimelockSanity(timelock).getMinDelay() returns (uint256 delay) {
            return delay > 0;
        } catch {
            return false;
        }
    }

    function _hookFlags() private pure returns (uint160) {
        return Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
    }

    function _logOwnership(
        ExternalConfiguration memory externalConfig,
        address deployer,
        bool handOffToSafe,
        bool handOffBeaconToTimelock
    ) private pure {
        if (!handOffToSafe) {
            console2.log("WARNING: Safe missing or failed getThreshold/getOwners sanity check");
            console2.log("WARNING: deployer stays owner of every contract", deployer);
            return;
        }
        console2.log(
            "Ownership nominated to Safe; Safe must acceptOwnership()", externalConfig.safe
        );
        if (handOffBeaconToTimelock) {
            console2.log("Curve beacon owner (timelock)", externalConfig.timelock);
        } else {
            console2.log("WARNING: no valid timelock; curve beacon owned by the Safe directly");
        }
    }

    function _logDeployment(
        Deployment memory deployment,
        ExternalConfiguration memory externalConfig,
        LaunchConfig memory launchConfig
    ) private pure {
        console2.log("Topblast Robinhood mainnet deployment");
        console2.log("GraduationThresholdWei", launchConfig.graduationThresholdNative);
        console2.log("VirtualNativeReserveWei", launchConfig.virtualNativeReserve);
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
        console2.log("Attester", externalConfig.attester);
        console2.log("Treasury", externalConfig.treasury);
        console2.log("PoolManager", externalConfig.poolManager);
        console2.log("PositionManager", externalConfig.positionManager);
        console2.log("Permit2", externalConfig.permit2);
    }
}
