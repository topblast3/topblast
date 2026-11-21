// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

interface ITopBlastLaunchFactory {
    function graduationAdapter() external view returns (address);
    function curveForToken(address token) external view returns (address);
}
