// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {CommonBase} from "forge-std/Base.sol";
import {StdCheats} from "forge-std/StdCheats.sol";
import {StdUtils} from "forge-std/StdUtils.sol";
import {OffRampRouter} from "../src/router/OffRampRouter.sol";
import {OnRampRouter} from "../src/router/OnRampRouter.sol";
import {MockToken} from "../src/tokens/MockToken.sol";
import {RoutersFixture} from "./Routers.t.sol";

/// @notice Random sequences of webhooks (with repeats) and sales against both routers.
contract RoutersHandler is CommonBase, StdCheats, StdUtils {
    OnRampRouter internal onRamp;
    OffRampRouter internal offRamp;
    MockToken internal btc;
    address internal issuer;
    address internal alice;

    uint256 public ghostSettled;
    uint256 public ghostDuplicateAttempts;

    constructor(OnRampRouter on_, OffRampRouter off_, MockToken btc_, address issuer_, address alice_) {
        onRamp = on_;
        offRamp = off_;
        btc = btc_;
        issuer = issuer_;
        alice = alice_;
    }

    /// A webhook for one of 20 Pix ids; the same id often arrives more than once.
    function buy(uint8 pixSeed, uint256 brlAmount) external {
        bytes32 id = keccak256(abi.encode("pix", pixSeed % 20));
        brlAmount = bound(brlAmount, 10e6, 100_000e6);
        bool wasSettled = onRamp.settled(id);
        vm.prank(issuer);
        try onRamp.settleBuy(id, alice, address(btc), brlAmount, 0) {
            ghostSettled++;
        } catch {
            if (wasSettled) ghostDuplicateAttempts++;
        }
    }

    function sell(uint256 amount) external {
        uint256 balance = btc.balanceOf(alice);
        if (balance == 0) return;
        amount = bound(amount, 1, balance);
        vm.startPrank(alice);
        btc.approve(address(offRamp), amount);
        offRamp.sell(address(btc), amount, 0, bytes32(0), block.timestamp + 1 hours);
        vm.stopPrank();
    }

    function settledCount() external view returns (uint256 count) {
        for (uint256 i; i < 20; i++) {
            if (onRamp.settled(keccak256(abi.encode("pix", i)))) count++;
        }
    }
}

contract RoutersInvariantTest is RoutersFixture {
    RoutersHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new RoutersHandler(onRamp, offRamp, btc, issuer, alice);
        targetContract(address(handler));
    }

    /// I2: each Pix id produces at most one purchase, however many webhooks arrive.
    function invariant_EachPixBuysAtMostOnce() public view {
        assertEq(handler.ghostSettled(), handler.settledCount());
    }

    /// Routers never keep tokens between operations.
    function invariant_RoutersHoldNothing() public view {
        _assertRoutersEmpty();
    }

    /// No BRLx stays in circulation on the routers' side: every sale burns what it received.
    function invariant_NoBrlOnRouters() public view {
        assertEq(brl.balanceOf(address(onRamp)) + brl.balanceOf(address(offRamp)), 0);
    }
}
