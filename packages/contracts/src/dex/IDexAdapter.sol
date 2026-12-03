// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title IDexAdapter
/// @notice Single swap entry point used by the routers, so the DEX can change without touching them.
/// @dev `path` uses the Uniswap V3 / PancakeSwap V3 encoding: token (20 bytes) | fee (3 bytes) | token ...
///      The adapter pulls `amountIn` of the first token from msg.sender (which must approve it first)
///      and sends at least `minOut` of the last token to `recipient`, or reverts.
interface IDexAdapter {
    function swapExactInput(bytes calldata path, uint256 amountIn, uint256 minOut, address recipient)
        external
        returns (uint256 amountOut);
}
