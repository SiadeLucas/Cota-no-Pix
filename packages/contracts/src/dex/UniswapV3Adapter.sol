// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {IDexAdapter} from "./IDexAdapter.sol";
import {ISwapRouter02} from "./ISwapRouter02.sol";

/// @title UniswapV3Adapter
/// @notice IDexAdapter over Uniswap V3's SwapRouter02 (official deployment on Base Sepolia).
/// @dev Production can point the same adapter at PancakeSwap V3 (a Uniswap V3 fork with the same
///      exactInput interface) on Base or BNB Chain mainnet.
contract UniswapV3Adapter is IDexAdapter {
    using SafeERC20 for IERC20;

    error InvalidPath();

    ISwapRouter02 public immutable router;

    constructor(ISwapRouter02 router_) {
        router = router_;
    }

    /// @inheritdoc IDexAdapter
    function swapExactInput(bytes calldata path, uint256 amountIn, uint256 minOut, address recipient)
        external
        returns (uint256 amountOut)
    {
        // A valid path is token(20) + n * (fee(3) + token(20)), n >= 1.
        if (path.length < 43 || (path.length - 20) % 23 != 0) revert InvalidPath();
        IERC20 tokenIn = IERC20(address(bytes20(path[:20])));

        tokenIn.safeTransferFrom(msg.sender, address(this), amountIn);
        tokenIn.forceApprove(address(router), amountIn);
        amountOut = router.exactInput(
            ISwapRouter02.ExactInputParams({
                path: path, recipient: recipient, amountIn: amountIn, amountOutMinimum: minOut
            })
        );
    }
}
