// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {CotaRoles} from "../CotaRoles.sol";

/// @title FundShares
/// @notice "Cota Fundo Global": fictitious fund shares issued and redeemed at the daily NAV, in USD.
/// @dev Primary issuance, no AMM. Shares and NAV use 6 decimals; NAV is USDx per share.
///      Only routers (ROUTER_ROLE) subscribe and redeem; the NAV publisher updates the NAV.
contract FundShares is ERC20, AccessControl {
    using SafeERC20 for IERC20;

    error StaleNav(uint256 updatedAt);
    error InvalidNav();
    error ZeroAmount();

    event NavPublished(uint256 navUsd, uint256 updatedAt);
    event Subscribed(address indexed to, uint256 usdAmount, uint256 shares, uint256 navUsd);
    event Redeemed(address indexed from, uint256 shares, uint256 usdAmount, uint256 navUsd);

    IERC20 public immutable usd;
    uint256 public navUsd;
    uint256 public navUpdatedAt;
    uint256 public immutable maxNavAge;

    constructor(IERC20 usd_, uint256 initialNav, uint256 maxNavAge_, address admin) ERC20("Cota Fundo Global", "COTA") {
        usd = usd_;
        maxNavAge = maxNavAge_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _setNav(initialNav);
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function publishNav(uint256 newNav) external onlyRole(CotaRoles.NAV_PUBLISHER_ROLE) {
        _setNav(newNav);
    }

    /// @notice Pulls `usdAmount` from the router and mints shares to `to` at the current NAV.
    function subscribe(address to, uint256 usdAmount)
        external
        onlyRole(CotaRoles.ROUTER_ROLE)
        returns (uint256 shares)
    {
        uint256 nav = _freshNav();
        if (usdAmount == 0) revert ZeroAmount();
        shares = usdAmount * 1e6 / nav;
        if (shares == 0) revert ZeroAmount();
        usd.safeTransferFrom(msg.sender, address(this), usdAmount);
        _mint(to, shares);
        emit Subscribed(to, usdAmount, shares, nav);
    }

    /// @notice Burns the router's `shares` and pays their value at the current NAV to the router.
    function redeem(uint256 shares) external onlyRole(CotaRoles.ROUTER_ROLE) returns (uint256 usdAmount) {
        uint256 nav = _freshNav();
        if (shares == 0) revert ZeroAmount();
        usdAmount = shares * nav / 1e6;
        _burn(msg.sender, shares);
        usd.safeTransfer(msg.sender, usdAmount);
        emit Redeemed(msg.sender, shares, usdAmount, nav);
    }

    function _setNav(uint256 newNav) private {
        if (newNav == 0) revert InvalidNav();
        navUsd = newNav;
        navUpdatedAt = block.timestamp;
        emit NavPublished(newNav, block.timestamp);
    }

    function _freshNav() private view returns (uint256) {
        if (block.timestamp > navUpdatedAt + maxNavAge) revert StaleNav(navUpdatedAt);
        return navUsd;
    }
}
