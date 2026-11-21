// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { BeaconProxy } from "@openzeppelin/contracts/proxy/beacon/BeaconProxy.sol";

/// @notice Factory-bound CREATE2 deployer for upgradeable curve instances.
contract TopBlastCurveDeployer {
    error AlreadyBound();
    error InvalidAddress();
    error Unauthorized();

    event CurveDeployed(address indexed curve, bytes32 indexed salt);
    event FactoryBound(address indexed factory);

    address public immutable binder;
    address public immutable beacon;
    address public factory;

    constructor(address binder_, address beacon_) {
        if (binder_ == address(0) || beacon_.code.length == 0) revert InvalidAddress();
        binder = binder_;
        beacon = beacon_;
    }

    function bindFactory(address factory_) external {
        if (msg.sender != binder || factory_.code.length == 0) revert Unauthorized();
        if (factory != address(0)) revert AlreadyBound();

        factory = factory_;
        emit FactoryBound(factory_);
    }

    function deploy(bytes32 salt, bytes calldata initializer) external returns (address curve) {
        if (msg.sender != factory) revert Unauthorized();

        curve = address(new BeaconProxy{ salt: salt }(beacon, initializer));
        emit CurveDeployed(curve, salt);
    }

    function predict(bytes32 salt, bytes calldata initializer) external view returns (address) {
        bytes memory creationCode =
            abi.encodePacked(type(BeaconProxy).creationCode, abi.encode(beacon, initializer));
        bytes32 digest = keccak256(
            abi.encodePacked(bytes1(0xff), address(this), salt, keccak256(creationCode))
        );
        return address(uint160(uint256(digest)));
    }
}
