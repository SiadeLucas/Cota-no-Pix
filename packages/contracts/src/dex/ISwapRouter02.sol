// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Our own declaration of the two external functions the adapter calls on a deployed
/// Uniswap V3 SwapRouter02 (PancakeSwap V3's SmartRouter has the same shape). It only describes
/// the public ABI of that contract; no Uniswap source is copied.
interface ISwapRouter02 {
    /// @param path Encoded route: token, fee, token, fee, token...
    /// @param recipient Who receives the output tokens.
    /// @param amountIn Exact amount of the first token to sell.
    /// @param amountOutMinimum The swap reverts if it would deliver less than this.
    struct ExactInputParams {
        bytes path;
        address recipient;
        uint256 amountIn;
        uint256 amountOutMinimum;
    }

    function exactInput(ExactInputParams calldata params) external payable returns (uint256 amountOut);

    function factory() external view returns (address);
}
