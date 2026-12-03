// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {CotaRoles} from "../src/CotaRoles.sol";

contract RolesHarness is AccessControl {
    constructor(address minter) {
        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
        _grantRole(CotaRoles.MINTER_ROLE, minter);
    }
}

contract CotaRolesTest is Test {
    function test_RoleIdsAreTheKeccakOfTheirNames() public pure {
        assertEq(CotaRoles.MINTER_ROLE, keccak256("MINTER_ROLE"));
        assertEq(CotaRoles.NAV_PUBLISHER_ROLE, keccak256("NAV_PUBLISHER_ROLE"));
        assertEq(CotaRoles.ELIGIBILITY_ADMIN_ROLE, keccak256("ELIGIBILITY_ADMIN_ROLE"));
        assertEq(CotaRoles.VERIFIER_ROLE, keccak256("VERIFIER_ROLE"));
    }

    function test_RolesAreDistinct() public pure {
        assertTrue(CotaRoles.MINTER_ROLE != CotaRoles.VERIFIER_ROLE);
        assertTrue(CotaRoles.MINTER_ROLE != CotaRoles.NAV_PUBLISHER_ROLE);
        assertTrue(CotaRoles.ELIGIBILITY_ADMIN_ROLE != CotaRoles.VERIFIER_ROLE);
    }

    function testFuzz_OnlyTheGrantedAccountIsMinter(address minter, address other) public {
        vm.assume(minter != other);
        RolesHarness harness = new RolesHarness(minter);
        assertTrue(harness.hasRole(CotaRoles.MINTER_ROLE, minter));
        assertFalse(harness.hasRole(CotaRoles.MINTER_ROLE, other));
    }
}
