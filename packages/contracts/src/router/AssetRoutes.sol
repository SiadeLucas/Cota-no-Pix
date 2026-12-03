// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {CotaRoles} from "../CotaRoles.sol";
import {IDexAdapter} from "../dex/IDexAdapter.sol";
import {FundShares} from "../fund/FundShares.sol";
import {MockToken} from "../tokens/MockToken.sol";

/// @title AssetRoutes
/// @notice Catalog of the assets a router can buy or sell, and how to reach each one from BRLx.
abstract contract AssetRoutes is AccessControl {
    enum Kind {
        None,
        Dex, // swapped on the DEX along `path`
        Fund // BRLx -> USDx on the DEX, then FundShares at NAV
    }

    struct Route {
        Kind kind;
        bytes path; // buy: BRLx -> ... -> asset (Dex) or BRLx -> ... -> USDx (Fund)
        bytes reversePath; // sell: asset -> ... -> BRLx (Dex) or USDx -> ... -> BRLx (Fund)
    }

    error UnknownAsset(address asset);
    error InvalidRoute();

    event RouteSet(address indexed asset, Kind kind, bytes path, bytes reversePath);

    MockToken public immutable brl;
    IDexAdapter public immutable adapter;
    FundShares public immutable fund;

    mapping(address asset => Route) internal _routes;

    constructor(MockToken brl_, IDexAdapter adapter_, FundShares fund_, address admin) {
        brl = brl_;
        adapter = adapter_;
        fund = fund_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function setRoute(address asset, Kind kind, bytes calldata path, bytes calldata reversePath)
        external
        onlyRole(CotaRoles.ROUTE_ADMIN_ROLE)
    {
        if (kind == Kind.None || path.length < 43 || reversePath.length < 43) revert InvalidRoute();
        if (address(bytes20(path[:20])) != address(brl)) revert InvalidRoute();
        if (address(bytes20(reversePath[reversePath.length - 20:])) != address(brl)) {
            revert InvalidRoute();
        }
        if (kind == Kind.Fund && asset != address(fund)) revert InvalidRoute();
        _routes[asset] = Route(kind, path, reversePath);
        emit RouteSet(asset, kind, path, reversePath);
    }

    function routeOf(address asset) external view returns (Route memory) {
        return _routes[asset];
    }

    function _route(address asset) internal view returns (Route storage r) {
        r = _routes[asset];
        if (r.kind == Kind.None) revert UnknownAsset(asset);
    }
}
