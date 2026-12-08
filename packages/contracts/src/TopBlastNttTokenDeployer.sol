// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { Ownable } from "@openzeppelin/contracts/access/Ownable.sol";
import { Ownable2Step } from "@openzeppelin/contracts/access/Ownable2Step.sol";

import { ICreateX } from "./interfaces/ICreateX.sol";
import { ITopBlastTokenDeployer } from "./interfaces/ITopBlastTokenDeployer.sol";
import { TopBlastConstants } from "./libraries/TopBlastConstants.sol";
import { TopBlastNttToken } from "./TopBlastNttToken.sol";

/// @dev Read-only view of a Wormhole NttManager, used to check a minter before it is set.
interface INttManagerView {
    function token() external view returns (address);
    function getMode() external view returns (uint8);
}

/// @notice Deploys Topblast NTT Mode tokens at the same address on Robinhood Chain and Elysium.
/// @dev This contract must itself sit at the same address on both chains (deployed through
/// CreateX with the same salt, binder and CreateX address). Tokens are created with CreateX
/// CREATE3 and a salt guarded to this contract, so the token address depends only on this
/// contract's address and the launch salt, never on constructor arguments or on the per-chain
/// curve. On the home chain the launch factory deploys the token with the full supply on its
/// curve; after graduation the keeper (an expander) deploys the same address on the spoke chain
/// with zero supply, then points each token at its NttManager.
contract TopBlastNttTokenDeployer is ITopBlastTokenDeployer, Ownable2Step {
    /// @dev Wormhole NTT ManagerBase.Mode.BURNING.
    uint8 public constant NTT_MODE_BURNING = 1;

    ICreateX public immutable createX;
    address public factory;

    mapping(address account => bool allowed) public isExpander;
    mapping(address token => bool deployed) public isNttToken;
    /// @notice EVM chain ID of the chain where the token launched on a bonding curve.
    mapping(address token => uint256 chainId) public homeChainIdOf;

    error AlreadyBound();
    error AlreadyDeployed();
    error InvalidAddress();
    error InvalidChain();
    error InvalidMinter();
    error Unauthorized();
    error UnknownToken();

    event ExpanderUpdated(address indexed account, bool allowed);
    event NttTokenDeployed(
        address indexed token, bytes32 indexed salt, uint256 indexed homeChainId, bool home
    );
    event NttMinterSet(address indexed token, address indexed nttManager);

    constructor(address binder, address createX_) Ownable(binder) {
        if (binder == address(0) || createX_ == address(0)) revert InvalidAddress();
        createX = ICreateX(createX_);
    }

    /// @notice Permanently binds the deployer to this chain's NTT launch factory.
    function bindFactory(address factory_) external onlyOwner {
        if (factory != address(0)) revert AlreadyBound();
        if (factory_ == address(0)) revert InvalidAddress();

        factory = factory_;
        emit FactoryBound(factory_);
    }

    /// @notice Allows or removes a keeper that deploys spoke tokens and sets minters.
    function setExpander(address account, bool allowed) external onlyOwner {
        if (account == address(0)) revert InvalidAddress();
        isExpander[account] = allowed;
        emit ExpanderUpdated(account, allowed);
    }

    /// @notice Deploys a home-chain token with the full supply on its curve. Factory only.
    function deploy(
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        bytes32 imageHash,
        address curve
    ) external returns (address token) {
        if (msg.sender != factory || curve == address(0)) revert Unauthorized();

        token = _create(
            salt,
            _initCode(name, symbol, metadataURI, imageHash, curve, TopBlastConstants.TOTAL_SUPPLY),
            block.chainid,
            true
        );

        // forge-lint: disable-next-line(reentrancy-events)
        emit TokenDeployed(token, curve, salt, keccak256(bytes(metadataURI)), imageHash);
    }

    /// @notice Deploys the same token on the spoke chain with zero supply. Expanders only.
    /// @param salt The salt the home-chain factory used, from NttTokenDeployed on the home chain.
    function deploySpoke(
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        bytes32 imageHash,
        uint256 homeChainId
    ) external returns (address token) {
        if (!isExpander[msg.sender]) revert Unauthorized();
        if (homeChainId == 0 || homeChainId == block.chainid) revert InvalidChain();

        token = _create(
            salt, _initCode(name, symbol, metadataURI, imageHash, address(0), 0), homeChainId, false
        );
    }

    /// @notice Makes a burning-mode NttManager for this token its one and only minter.
    function setMinter(address token, address nttManager) external {
        if (!isExpander[msg.sender] && msg.sender != owner()) revert Unauthorized();
        if (!isNttToken[token]) revert UnknownToken();
        if (
            nttManager.code.length == 0 || INttManagerView(nttManager).token() != token
                || INttManagerView(nttManager).getMode() != NTT_MODE_BURNING
        ) revert InvalidMinter();

        TopBlastNttToken(token).setMinter(nttManager);
        emit NttMinterSet(token, nttManager);
    }

    /// @notice Address a launch salt resolves to; identical on every chain with this deployer.
    function predictTokenAddress(bytes32 salt) external view returns (address) {
        return createX.computeCreate3Address(_guardedSalt(createXSalt(salt, block.chainid)));
    }

    function predictTokenAddress(bytes32 salt, uint256 homeChainId) external view returns (address) {
        return createX.computeCreate3Address(_guardedSalt(createXSalt(salt, homeChainId)));
    }

    /// @notice The CreateX salt for a launch salt scoped to the current chain.
    function createXSalt(bytes32 salt) public view returns (bytes32) {
        return createXSalt(salt, block.chainid);
    }

    /// @notice The CreateX salt for a launch salt and origin `homeChainId`: this contract,
    /// no redeploy protection (so the spoke matches the home chain address), then 11 bytes of
    /// `keccak256(abi.encode(salt, homeChainId))` so two home launches on different chains never collide.
    function createXSalt(bytes32 salt, uint256 homeChainId) public view returns (bytes32) {
        bytes32 scopedSalt = keccak256(abi.encode(salt, homeChainId));
        return bytes32(
            abi.encodePacked(address(this), bytes1(0x00), bytes11(uint88(uint256(scopedSalt))))
        );
    }

    function _initCode(
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        bytes32 imageHash,
        address holder,
        uint256 supply
    ) private view returns (bytes memory) {
        return bytes.concat(
            type(TopBlastNttToken).creationCode,
            abi.encode(
                name,
                symbol,
                metadataURI,
                keccak256(bytes(metadataURI)),
                imageHash,
                address(this),
                holder,
                supply
            )
        );
    }

    function _create(bytes32 salt, bytes memory initCode, uint256 homeChainId, bool home)
        private
        returns (address token)
    {
        token = createX.deployCreate3(createXSalt(salt, homeChainId), initCode);
        if (isNttToken[token]) revert AlreadyDeployed();

        isNttToken[token] = true;
        homeChainIdOf[token] = homeChainId;
        // forge-lint: disable-next-line(reentrancy-events)
        emit NttTokenDeployed(token, salt, homeChainId, home);
    }

    /// @dev CreateX's guard for a salt that names the caller and has no redeploy protection.
    function _guardedSalt(bytes32 salt) private view returns (bytes32) {
        return keccak256(abi.encode(bytes32(uint256(uint160(address(this)))), salt));
    }
}
