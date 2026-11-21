// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface ITopBlastTokenDeployer {
    event FactoryBound(address indexed factory);

    event TokenDeployed(
        address indexed token,
        address indexed curve,
        bytes32 indexed salt,
        bytes32 metadataHash,
        bytes32 imageHash
    );

    function factory() external view returns (address);

    function bindFactory(address factory_) external;

    function deploy(
        bytes32 salt,
        string calldata name,
        string calldata symbol,
        string calldata metadataURI,
        bytes32 imageHash,
        address curve
    ) external returns (address token);
}
