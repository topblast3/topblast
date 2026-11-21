// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface ITopBlastFeeVault {
    function factory() external view returns (address);
    function hook() external view returns (address);
    function registerCurve(address curve) external;
    function depositCreatorFee(address token, address creator) external payable;
    function depositProtocolFee(address token) external payable;
    function depositProtectionFee(address token) external payable;
}
