// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title CotaRoles
/// @notice Access-control roles shared by the Cota no Pix contracts (fictitious fund, testnet only).
/// @dev No role can move a holder's shares: the issuer only mints paid shares (see docs, "Carteira Invisível").
library CotaRoles {
    /// @notice Issuer service: mints shares after a confirmed (simulated) Pix payment.
    bytes32 internal constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @notice Publishes the daily NAV (fictitious) on NavOracle.
    bytes32 internal constant NAV_PUBLISHER_ROLE = keccak256("NAV_PUBLISHER_ROLE");

    /// @notice Sets an account as eligible or not (an address and a yes/no, no personal data).
    bytes32 internal constant ELIGIBILITY_ADMIN_ROLE = keccak256("ELIGIBILITY_ADMIN_ROLE");

    /// @notice Verifier service: finalizes or cancels redemption requests.
    bytes32 internal constant VERIFIER_ROLE = keccak256("VERIFIER_ROLE");

    /// @notice Issuer service: settles a confirmed Pix purchase on the OnRampRouter.
    bytes32 internal constant ISSUER_ROLE = keccak256("ISSUER_ROLE");

    /// @notice Routers allowed to subscribe and redeem fund shares.
    bytes32 internal constant ROUTER_ROLE = keccak256("ROUTER_ROLE");

    /// @notice Configures asset routes on the routers.
    bytes32 internal constant ROUTE_ADMIN_ROLE = keccak256("ROUTE_ADMIN_ROLE");
}
