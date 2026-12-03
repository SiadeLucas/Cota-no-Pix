// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CotaRoles} from "../CotaRoles.sol";
import {IDexAdapter} from "../dex/IDexAdapter.sol";
import {FundShares} from "../fund/FundShares.sol";
import {MockToken} from "../tokens/MockToken.sol";
import {AssetRoutes} from "./AssetRoutes.sol";

/// @title OnRampRouter
/// @notice Turns a confirmed Pix into the asset the person chose, in one transaction:
///         mint BRLx -> swap on the DEX -> deliver to the person's account (or subscribe fund shares).
/// @dev Idempotent per `issuanceId` (keccak256 of the Pix txid). If the price moved beyond `minOut`
///      or a pool cannot fill the order, the whole transaction reverts and nothing is minted.
contract OnRampRouter is AssetRoutes, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error AlreadySettled(bytes32 issuanceId);
    error ZeroAmount();
    error InsufficientOutput(uint256 amountOut, uint256 minOut);

    event Bought(
        bytes32 indexed issuanceId, address indexed account, address indexed asset, uint256 brlAmount, uint256 amountOut
    );

    mapping(bytes32 issuanceId => bool) public settled;

    constructor(MockToken brl_, IDexAdapter adapter_, FundShares fund_, address admin)
        AssetRoutes(brl_, adapter_, fund_, admin)
    {}

    function settleBuy(bytes32 issuanceId, address account, address asset, uint256 brlAmount, uint256 minOut)
        external
        onlyRole(CotaRoles.ISSUER_ROLE)
        nonReentrant
        returns (uint256 amountOut)
    {
        if (settled[issuanceId]) revert AlreadySettled(issuanceId);
        if (brlAmount == 0) revert ZeroAmount();
        Route storage r = _route(asset);
        settled[issuanceId] = true;

        brl.mint(address(this), brlAmount);
        IERC20(address(brl)).forceApprove(address(adapter), brlAmount);

        if (r.kind == Kind.Dex) {
            amountOut = adapter.swapExactInput(r.path, brlAmount, minOut, account);
        } else {
            uint256 usdAmount = adapter.swapExactInput(r.path, brlAmount, 0, address(this));
            IERC20 usd = fund.usd();
            usd.forceApprove(address(fund), usdAmount);
            amountOut = fund.subscribe(account, usdAmount);
            if (amountOut < minOut) revert InsufficientOutput(amountOut, minOut);
        }

        emit Bought(issuanceId, account, asset, brlAmount, amountOut);
    }
}
