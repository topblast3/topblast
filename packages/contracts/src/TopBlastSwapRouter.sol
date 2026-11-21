// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import { IERC20 } from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import { SafeERC20 } from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {
    ReentrancyGuardTransient
} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";

import { TopBlastCurve } from "./TopBlastCurve.sol";
import { ITopBlastLaunchFactory } from "./interfaces/ITopBlastLaunchFactory.sol";

/// @notice Routes pre-graduation trades while post-graduation routing remains fail-closed.
contract TopBlastSwapRouter is ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    error InvalidRecipient();
    error InvalidFactory();
    error TokenNotRegistered();
    error PostGraduationRouteUnavailable();

    ITopBlastLaunchFactory public immutable factory;

    constructor(address factory_) {
        if (factory_.code.length == 0) revert InvalidFactory();
        factory = ITopBlastLaunchFactory(factory_);
    }

    function buy(address token, address recipient, uint256 minTokensOut, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256 tokensOut)
    {
        if (recipient == address(0)) revert InvalidRecipient();
        TopBlastCurve curve = _activeCurve(token);
        tokensOut = curve.buyTo{ value: msg.value }(recipient, minTokensOut, deadline);
    }

    function sell(
        address token,
        uint256 tokenAmount,
        uint256 minNativeOut,
        uint256 deadline,
        address payable recipient
    ) external nonReentrant returns (uint256 nativeOut) {
        if (recipient == address(0)) revert InvalidRecipient();
        TopBlastCurve curve = _activeCurve(token);

        IERC20(token).safeTransferFrom(msg.sender, address(this), tokenAmount);
        IERC20(token).forceApprove(address(curve), tokenAmount);
        nativeOut = curve.sellTo(tokenAmount, minNativeOut, deadline, recipient);
        IERC20(token).forceApprove(address(curve), 0);
    }

    function quoteBuy(address token, uint256 nativeAmount)
        external
        view
        returns (
            uint256 tokensOut,
            uint256 protocolFee,
            uint256 creatorFee,
            uint256 protectionTax,
            uint256 acceptedGross
        )
    {
        return _activeCurve(token).quoteBuy(nativeAmount);
    }

    function quoteSell(address token, uint256 tokenAmount)
        external
        view
        returns (uint256 nativeOut, uint256 protocolFee, uint256 creatorFee)
    {
        return _activeCurve(token).quoteSell(tokenAmount);
    }

    function _activeCurve(address token) private view returns (TopBlastCurve curve) {
        address curveAddress = factory.curveForToken(token);
        if (curveAddress == address(0)) revert TokenNotRegistered();

        curve = TopBlastCurve(payable(curveAddress));
        if (curve.graduationState() != 0 || curve.thresholdReached()) {
            revert PostGraduationRouteUnavailable();
        }
    }
}
