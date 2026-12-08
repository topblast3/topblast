// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

/// @notice The part of CreateX (pcaversaccio/createx) that Topblast NTT Mode uses. CreateX lives
/// at 0xba5Ed099633D3B313e4D5F7bdc1305d3c28ba5Ed on Robinhood Chain (4663) and Elysium (99901).
interface ICreateX {
    /// @dev A salt whose first 20 bytes are the caller and whose 21st byte is 0x00 is guarded as
    /// keccak256(abi.encode(caller, salt)): only that caller can use it, and the resulting address
    /// is the same on every chain where CreateX is at the same address.
    function deployCreate3(bytes32 salt, bytes memory initCode)
        external
        payable
        returns (address newContract);

    /// @dev Takes the already guarded salt and uses CreateX itself as the deployer.
    function computeCreate3Address(bytes32 salt) external view returns (address computedAddress);
}
