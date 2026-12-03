// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IDexAdapter} from "../dex/IDexAdapter.sol";
import {FundShares} from "../fund/FundShares.sol";
import {MockToken} from "../tokens/MockToken.sol";
import {AssetRoutes} from "./AssetRoutes.sol";

/// @title OffRampRouter
/// @notice Sells an asset for BRLx and burns it, emitting the request the verifier pays by Pix.
/// @dev Called by the person's smart account after they confirm the Portuguese sentence; its
///      keccak256 (`textHash`) is recorded so the verifier can re-render it (rule V6, WYSIWYS).
///      The on-chain leg is atomic: either the asset is sold for at least `minBrlOut` and burned,
///      or nothing happens. The Pix leg is paid afterwards by the verifier.
contract OffRampRouter is AssetRoutes, ReentrancyGuard {
    using SafeERC20 for IERC20;

    error Expired(uint256 deadline);
    error ZeroAmount();

    event SellRequested(
        bytes32 indexed requestId,
        address indexed account,
        address indexed asset,
        uint256 amountIn,
        uint256 brlOut,
        bytes32 textHash
    );

    mapping(address account => uint256) public nonces;

    constructor(MockToken brl_, IDexAdapter adapter_, FundShares fund_, address admin)
        AssetRoutes(brl_, adapter_, fund_, admin)
    {}

    function sell(address asset, uint256 amountIn, uint256 minBrlOut, bytes32 textHash, uint256 deadline)
        external
        nonReentrant
        returns (bytes32 requestId, uint256 brlOut)
    {
        if (block.timestamp > deadline) revert Expired(deadline);
        if (amountIn == 0) revert ZeroAmount();
        Route storage r = _route(asset);

        IERC20(asset).safeTransferFrom(msg.sender, address(this), amountIn);

        if (r.kind == Kind.Dex) {
            IERC20(asset).forceApprove(address(adapter), amountIn);
            brlOut = adapter.swapExactInput(r.reversePath, amountIn, minBrlOut, address(this));
        } else {
            uint256 usdAmount = fund.redeem(amountIn);
            fund.usd().forceApprove(address(adapter), usdAmount);
            brlOut = adapter.swapExactInput(r.reversePath, usdAmount, minBrlOut, address(this));
        }

        brl.burn(brlOut);
        requestId = keccak256(abi.encode(block.chainid, address(this), msg.sender, nonces[msg.sender]++));
        emit SellRequested(requestId, msg.sender, asset, amountIn, brlOut, textHash);
    }
}
