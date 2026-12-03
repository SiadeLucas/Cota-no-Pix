// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IDexAdapter} from "../../src/dex/IDexAdapter.sol";
import {MockToken} from "../../src/tokens/MockToken.sol";

/// @notice Deterministic DEX for unit tests: fixed rate per (first token, last token) of the path.
/// Pulls the input and mints the output (it holds MINTER_ROLE on the test tokens).
contract MockDexAdapter is IDexAdapter {
    error NoRate(address tokenIn, address tokenOut);
    error Slippage(uint256 amountOut, uint256 minOut);

    struct Rate {
        uint256 num;
        uint256 den;
    }

    mapping(address => mapping(address => Rate)) public rates;

    function setRate(address tokenIn, address tokenOut, uint256 num, uint256 den) external {
        rates[tokenIn][tokenOut] = Rate(num, den);
    }

    function swapExactInput(bytes calldata path, uint256 amountIn, uint256 minOut, address recipient)
        external
        returns (uint256 amountOut)
    {
        address tokenIn = address(bytes20(path[:20]));
        address tokenOut = address(bytes20(path[path.length - 20:]));
        Rate memory r = rates[tokenIn][tokenOut];
        if (r.den == 0) revert NoRate(tokenIn, tokenOut);

        IERC20(tokenIn).transferFrom(msg.sender, address(this), amountIn);
        amountOut = amountIn * r.num / r.den;
        if (amountOut < minOut) revert Slippage(amountOut, minOut);
        MockToken(tokenOut).mint(recipient, amountOut);
    }
}
