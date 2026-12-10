// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Script } from "forge-std/Script.sol";
import { console2 } from "forge-std/console2.sol";
import { ERC1967Proxy } from "@openzeppelin/contracts/proxy/ERC1967/ERC1967Proxy.sol";
import { IPoolManager } from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import { Hooks } from "@uniswap/v4-core/src/libraries/Hooks.sol";
import { HookMiner } from "@uniswap/v4-periphery/src/utils/HookMiner.sol";

import { TopBlastChainConfig } from "../src/TopBlastChainConfig.sol";
import { TopBlastCurveDeployer } from "../src/TopBlastCurveDeployer.sol";
import { TopBlastFeeVault } from "../src/TopBlastFeeVault.sol";
import { TopBlastHook } from "../src/TopBlastHook.sol";
import { TopBlastLaunchFactory } from "../src/TopBlastLaunchFactory.sol";
import { TopBlastNttTokenDeployer } from "../src/TopBlastNttTokenDeployer.sol";
import { TopBlastSwapRouter } from "../src/TopBlastSwapRouter.sol";
import { TopBlastV4GraduationAdapter } from "../src/TopBlastV4GraduationAdapter.sol";

interface ICreateXDeploy {
    function deployCreate2(bytes32 salt, bytes memory initCode)
        external
        payable
        returns (address newContract);
    function computeCreate2Address(bytes32 salt, bytes32 initCodeHash)
        external
        view
        returns (address computedAddress);
}

interface ISafeCheck {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

/// @notice Deploys the Topblast NTT Mode launch stack on Robinhood Chain (4663) or Elysium
/// (99901) mainnet, or Robinhood testnet (46630), next to the existing Topblast core:
/// - TopBlastNttTokenDeployer through CreateX CREATE2 with a salt guarded to the deployer EOA, so
///   it lands at the SAME address on both chains (run with the same deployer key on each);
/// - a second launch factory, curve deployer, fee vault, Uniswap v4 hook, graduation adapter and
///   swap router, all bound to that factory.
/// Shared with the existing core (read from the chain-specific bootstrap manifest): chain config,
/// quote registry, protection policy registry and the curve beacon (so curve upgrades apply to
/// both stacks). The treasury, buyback operator and cap are copied from the live core. Normal
/// launches keep using the existing factory and are not touched. Launches no tokens.
/// Env: TOPBLAST_DEPLOYER_PRIVATE_KEY; optional TOPBLAST_NTT_EXPANDER_ADDRESS (keeper) and
/// TOPBLAST_SAFE_ADDRESS (ownership is nominated to it only when it passes a Safe sanity check).
contract DeployTopblastNttStack is Script {
    uint256 public constant ROBINHOOD_MAINNET = 4663;
    uint256 public constant ROBINHOOD_TESTNET = 46_630;
    uint256 public constant ELYSIUM_MAINNET = 99_901;
    address public constant CREATEX = 0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed;
    address private constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    bytes11 private constant NTT_DEPLOYER_ENTROPY = bytes11(keccak256("TOPBLAST_NTT_TOKEN_DEPLOYER_V1"));

    struct Core {
        address chainConfig;
        address quoteRegistry;
        address protectionRegistry;
        address curveBeacon;
        address feeVault;
        address poolManager;
        address positionManager;
        address permit2;
        uint24 lpFee;
        int24 tickSpacing;
    }

    struct NttStack {
        TopBlastNttTokenDeployer tokenDeployer;
        TopBlastFeeVault feeVault;
        TopBlastCurveDeployer curveDeployer;
        TopBlastLaunchFactory factory;
        TopBlastHook hook;
        TopBlastV4GraduationAdapter graduationAdapter;
        TopBlastSwapRouter swapRouter;
    }

    function run() external returns (NttStack memory stack) {
        require(
            block.chainid == ROBINHOOD_MAINNET || block.chainid == ELYSIUM_MAINNET
                || block.chainid == ROBINHOOD_TESTNET,
            "Unsupported Topblast NTT chain"
        );
        uint256 deployerKey = vm.envUint("TOPBLAST_DEPLOYER_PRIVATE_KEY");
        address deployer = vm.addr(deployerKey);
        address expander = vm.envOr("TOPBLAST_NTT_EXPANDER_ADDRESS", address(0));
        address safe = vm.envOr("TOPBLAST_SAFE_ADDRESS", address(0));
        Core memory core = existingCore();
        _validate(core, deployer);
        bool handOff = _isSafe(safe);

        vm.startBroadcast(deployerKey);
        stack.tokenDeployer = _deployTokenDeployer(deployer);
        _deployLaunchStack(stack, core, deployer);
        _wireAndActivate(stack, core, expander);
        if (handOff) _handOffOwnership(stack, safe);
        vm.stopBroadcast();

        _log(stack, deployer, expander, safe, handOff);
    }

    /// @notice Address the NTT token deployer gets for a deployer EOA; the same on both chains.
    function predictTokenDeployer(address deployer) public view returns (address) {
        return ICreateXDeploy(CREATEX)
            .computeCreate2Address(
                _guardedSalt(deployer, _tokenDeployerSalt(deployer)),
                keccak256(_tokenDeployerInitCode(deployer))
            );
    }

    /// @notice The live Topblast core this stack shares.
    function existingCore() public view returns (Core memory core) {
        string memory chain = block.chainid == ELYSIUM_MAINNET ? "elysium" : "robinhood";
        string memory stage = block.chainid == ROBINHOOD_TESTNET ? "testnet" : "mainnet";
        string memory json = vm.readFile(
            string.concat(vm.projectRoot(), "/../../deploy/", chain, "-", stage, "-bootstrap.json")
        );
        require(vm.parseJsonUint(json, ".chainId") == block.chainid, "Bootstrap chain mismatch");
        core.chainConfig = vm.parseJsonAddress(json, ".core.chainConfig");
        core.quoteRegistry = vm.parseJsonAddress(json, ".core.quoteRegistry");
        core.protectionRegistry = vm.parseJsonAddress(json, ".core.protectionPolicyRegistry");
        core.curveBeacon = vm.parseJsonAddress(json, ".core.curveBeacon");
        core.feeVault = vm.parseJsonAddress(json, ".core.feeVault");
        core.poolManager = vm.parseJsonAddress(json, ".v4.poolManager");
        core.positionManager = vm.parseJsonAddress(json, ".v4.positionManager");
        core.permit2 = vm.parseJsonAddress(json, ".v4.permit2");
        core.lpFee = uint24(vm.parseJsonUint(json, ".configuration.lpFee"));
        core.tickSpacing = int24(int256(vm.parseJsonUint(json, ".configuration.tickSpacing")));
    }

    /// @dev Reuses the deployer if an earlier run (or the other chain's run) already placed it.
    function _deployTokenDeployer(address deployer)
        private
        returns (TopBlastNttTokenDeployer tokenDeployer)
    {
        address predicted = predictTokenDeployer(deployer);
        if (predicted.code.length > 0) return TopBlastNttTokenDeployer(predicted);

        tokenDeployer = TopBlastNttTokenDeployer(
            ICreateXDeploy(CREATEX)
                .deployCreate2(_tokenDeployerSalt(deployer), _tokenDeployerInitCode(deployer))
        );
        require(address(tokenDeployer) == predicted, "NTT token deployer address mismatch");
    }

    function _deployLaunchStack(NttStack memory stack, Core memory core, address deployer)
        private
    {
        TopBlastFeeVault feeVaultImplementation = new TopBlastFeeVault();
        address treasury = TopBlastChainConfig(core.chainConfig).treasury();
        stack.feeVault = TopBlastFeeVault(
            payable(address(
                    new ERC1967Proxy(
                        address(feeVaultImplementation),
                        abi.encodeCall(TopBlastFeeVault.initialize, (deployer, treasury))
                    )
                ))
        );
        stack.curveDeployer = new TopBlastCurveDeployer(deployer, core.curveBeacon);

        TopBlastLaunchFactory factoryImplementation = new TopBlastLaunchFactory();
        stack.factory = TopBlastLaunchFactory(
            payable(address(
                    new ERC1967Proxy(
                        address(factoryImplementation),
                        abi.encodeCall(
                            TopBlastLaunchFactory.initialize,
                            (
                                deployer,
                                core.chainConfig,
                                core.quoteRegistry,
                                core.protectionRegistry,
                                address(stack.feeVault),
                                address(stack.tokenDeployer),
                                address(stack.curveDeployer)
                            )
                        )
                    )
                ))
        );

        stack.hook = _deployHook(core.poolManager, address(stack.factory), address(stack.feeVault));
        stack.graduationAdapter = new TopBlastV4GraduationAdapter(
            address(stack.factory),
            core.positionManager,
            core.permit2,
            address(stack.hook),
            payable(treasury),
            core.lpFee,
            core.tickSpacing
        );
        stack.swapRouter = new TopBlastSwapRouter(address(stack.factory));
    }

    function _wireAndActivate(NttStack memory stack, Core memory core, address expander) private {
        TopBlastFeeVault liveFeeVault = TopBlastFeeVault(payable(core.feeVault));
        stack.tokenDeployer.bindFactory(address(stack.factory));
        if (expander != address(0)) stack.tokenDeployer.setExpander(expander, true);
        stack.curveDeployer.bindFactory(address(stack.factory));
        stack.feeVault.setFactory(address(stack.factory));
        stack.feeVault.setHook(address(stack.hook));
        stack.feeVault
            .setBuybackOperator(
                liveFeeVault.buybackOperator(), liveFeeVault.buybackWithdrawalCap()
            );
        stack.factory.setGraduationAdapter(address(stack.graduationAdapter));
        stack.factory.setSwapRouter(address(stack.swapRouter));
        stack.factory.activate();
        require(
            stack.factory.wiringStatus() == stack.factory.REQUIRED_WIRING(),
            "Incomplete NTT factory wiring"
        );
    }

    /// @dev Ownable2Step: the Safe must acceptOwnership() on each contract.
    function _handOffOwnership(NttStack memory stack, address safe) private {
        stack.tokenDeployer.transferOwnership(safe);
        stack.feeVault.transferOwnership(safe);
        stack.factory.transferOwnership(safe);
    }

    function _deployHook(address poolManager, address factory, address feeVault)
        private
        returns (TopBlastHook hook)
    {
        bytes memory arguments = abi.encode(IPoolManager(poolManager), factory, feeVault);
        (address predicted, bytes32 salt) = HookMiner.find(
            CREATE2_DEPLOYER, _hookFlags(), type(TopBlastHook).creationCode, arguments
        );
        hook = new TopBlastHook{ salt: salt }(IPoolManager(poolManager), factory, feeVault);
        require(address(hook) == predicted, "Hook address mismatch");
    }

    function _validate(Core memory core, address deployer) private view {
        require(deployer.balance > 0, "Deployer has no native balance");
        require(CREATEX.code.length > 0, "CreateX has no code");
        require(CREATE2_DEPLOYER.code.length > 0, "CREATE2 deployer has no code");
        require(core.chainConfig.code.length > 0, "Chain config has no code");
        require(core.curveBeacon.code.length > 0, "Curve beacon has no code");
        require(core.feeVault.code.length > 0, "Live fee vault has no code");
        require(core.poolManager.code.length > 0, "PoolManager has no code");
        require(core.positionManager.code.length > 0, "PositionManager has no code");
        require(core.permit2.code.length > 0, "Permit2 has no code");
        require(core.tickSpacing > 0, "Tick spacing must be positive");
    }

    function _isSafe(address safe) private view returns (bool) {
        if (safe == address(0) || safe.code.length == 0) return false;
        try ISafeCheck(safe).getThreshold() returns (uint256 threshold) {
            if (threshold == 0) return false;
            try ISafeCheck(safe).getOwners() returns (address[] memory owners) {
                return owners.length >= threshold;
            } catch {
                return false;
            }
        } catch {
            return false;
        }
    }

    function _tokenDeployerSalt(address deployer) private pure returns (bytes32) {
        return bytes32(abi.encodePacked(deployer, bytes1(0x00), NTT_DEPLOYER_ENTROPY));
    }

    function _tokenDeployerInitCode(address deployer) private pure returns (bytes memory) {
        return bytes.concat(
            type(TopBlastNttTokenDeployer).creationCode, abi.encode(deployer, CREATEX)
        );
    }

    /// @dev CreateX guard for a salt that names the caller and has no redeploy protection.
    function _guardedSalt(address caller, bytes32 salt) private pure returns (bytes32) {
        return keccak256(abi.encode(bytes32(uint256(uint160(caller))), salt));
    }

    function _hookFlags() private pure returns (uint160) {
        return Hooks.BEFORE_INITIALIZE_FLAG | Hooks.BEFORE_SWAP_FLAG | Hooks.AFTER_SWAP_FLAG
            | Hooks.BEFORE_SWAP_RETURNS_DELTA_FLAG | Hooks.AFTER_SWAP_RETURNS_DELTA_FLAG;
    }

    function _log(
        NttStack memory stack,
        address deployer,
        address expander,
        address safe,
        bool handOff
    ) private view {
        console2.log("Topblast NTT stack, chain", block.chainid);
        console2.log("NttTokenDeployer (same on both chains)", address(stack.tokenDeployer));
        console2.log("NttFactory", address(stack.factory));
        console2.log("NttCurveDeployer", address(stack.curveDeployer));
        console2.log("NttFeeVault", address(stack.feeVault));
        console2.log("NttHook", address(stack.hook));
        console2.log("NttGraduationAdapter", address(stack.graduationAdapter));
        console2.log("NttSwapRouter", address(stack.swapRouter));
        console2.log("Expander", expander);
        if (handOff) {
            console2.log("Ownership nominated to Safe; Safe must acceptOwnership()", safe);
        } else {
            console2.log("WARNING: no valid Safe; deployer stays owner", deployer);
        }
    }
}
