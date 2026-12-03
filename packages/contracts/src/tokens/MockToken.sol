// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {CotaRoles} from "../CotaRoles.sol";

/// @title MockToken
/// @notice Fictitious testnet asset (BRLx, USDx, Bitcoin, Ethereum, BNB) with a mint role.
/// @dev Holders can burn their own balance; only MINTER_ROLE can create supply.
contract MockToken is ERC20, ERC20Burnable, AccessControl {
    uint8 private immutable _decimals;

    constructor(string memory name_, string memory symbol_, uint8 decimals_, address admin) ERC20(name_, symbol_) {
        _decimals = decimals_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function decimals() public view override returns (uint8) {
        return _decimals;
    }

    function mint(address to, uint256 amount) external onlyRole(CotaRoles.MINTER_ROLE) {
        _mint(to, amount);
    }
}
