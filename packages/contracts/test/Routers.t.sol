// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {CotaRoles} from "../src/CotaRoles.sol";
import {FundShares} from "../src/fund/FundShares.sol";
import {AssetRoutes} from "../src/router/AssetRoutes.sol";
import {OffRampRouter} from "../src/router/OffRampRouter.sol";
import {OnRampRouter} from "../src/router/OnRampRouter.sol";
import {MockToken} from "../src/tokens/MockToken.sol";
import {MockDexAdapter} from "./mocks/MockDexAdapter.sol";

/// @notice Shared fixture: BRLx, USDx and Bitcoin, the fund, a deterministic DEX and both routers.
abstract contract RoutersFixture is Test {
    uint24 internal constant FEE = 3000;

    MockToken internal brl;
    MockToken internal usd;
    MockToken internal btc;
    FundShares internal fund;
    MockDexAdapter internal dex;
    OnRampRouter internal onRamp;
    OffRampRouter internal offRamp;

    address internal issuer = makeAddr("issuer");
    address internal alice = makeAddr("alice");

    function setUp() public virtual {
        brl = new MockToken("Real digital", "BRLx", 6, address(this));
        usd = new MockToken("Dolar digital", "USDx", 6, address(this));
        btc = new MockToken("Bitcoin", "BTC", 8, address(this));
        fund = new FundShares(usd, 10.2e6, 1 days, address(this));
        dex = new MockDexAdapter();
        onRamp = new OnRampRouter(brl, dex, fund, address(this));
        offRamp = new OffRampRouter(brl, dex, fund, address(this));

        brl.grantRole(CotaRoles.MINTER_ROLE, address(onRamp));
        for (uint256 i; i < 3; i++) {
            MockToken t = i == 0 ? brl : i == 1 ? usd : btc;
            t.grantRole(CotaRoles.MINTER_ROLE, address(dex));
        }
        fund.grantRole(CotaRoles.ROUTER_ROLE, address(onRamp));
        fund.grantRole(CotaRoles.ROUTER_ROLE, address(offRamp));
        onRamp.grantRole(CotaRoles.ISSUER_ROLE, issuer);
        onRamp.grantRole(CotaRoles.ROUTE_ADMIN_ROLE, address(this));
        offRamp.grantRole(CotaRoles.ROUTE_ADMIN_ROLE, address(this));

        // Mid prices: US$ 1 = R$ 5,10 ; 1 BTC = US$ 95.000
        dex.setRate(address(brl), address(usd), 100, 510);
        dex.setRate(address(usd), address(brl), 510, 100);
        dex.setRate(address(brl), address(btc), 100 * 1e8, 510 * 95_000e6);
        dex.setRate(address(btc), address(brl), 510 * 95_000e6, 100 * 1e8);

        bytes memory toBtc = abi.encodePacked(address(brl), FEE, address(usd), FEE, address(btc));
        bytes memory fromBtc = abi.encodePacked(address(btc), FEE, address(usd), FEE, address(brl));
        bytes memory toUsd = abi.encodePacked(address(brl), FEE, address(usd));
        bytes memory fromUsd = abi.encodePacked(address(usd), FEE, address(brl));
        for (uint256 i; i < 2; i++) {
            AssetRoutes r = i == 0 ? AssetRoutes(onRamp) : AssetRoutes(offRamp);
            r.setRoute(address(btc), AssetRoutes.Kind.Dex, toBtc, fromBtc);
            r.setRoute(address(fund), AssetRoutes.Kind.Fund, toUsd, fromUsd);
        }
    }

    function _buy(bytes32 id, address account, address asset, uint256 brlAmount, uint256 minOut)
        internal
        returns (uint256)
    {
        vm.prank(issuer);
        return onRamp.settleBuy(id, account, asset, brlAmount, minOut);
    }

    function _assertRoutersEmpty() internal view {
        address[4] memory tokens = [address(brl), address(usd), address(btc), address(fund)];
        for (uint256 i; i < tokens.length; i++) {
            assertEq(MockToken(tokens[i]).balanceOf(address(onRamp)), 0, "onRamp holds tokens");
            assertEq(MockToken(tokens[i]).balanceOf(address(offRamp)), 0, "offRamp holds tokens");
        }
    }
}

contract OnRampRouterTest is RoutersFixture {
    bytes32 internal constant PIX = keccak256("DEMO-PIX-001");

    function test_BuyBitcoinWithOnePixDeliversToTheAccount() public {
        // R$ 510,00 -> US$ 100 -> 100 / 95.000 BTC = 0,00105263 BTC (8 decimals)
        uint256 out = _buy(PIX, alice, address(btc), 510e6, 105_000);
        assertEq(out, 105_263);
        assertEq(btc.balanceOf(alice), 105_263);
        assertTrue(onRamp.settled(PIX));
        _assertRoutersEmpty();
    }

    function test_EmitsBought() public {
        vm.expectEmit(address(onRamp));
        emit OnRampRouter.Bought(PIX, alice, address(btc), 510e6, 105_263);
        _buy(PIX, alice, address(btc), 510e6, 0);
    }

    function test_RevertWhen_SamePixIsSettledTwice() public {
        _buy(PIX, alice, address(btc), 510e6, 0);
        vm.expectRevert(abi.encodeWithSelector(OnRampRouter.AlreadySettled.selector, PIX));
        _buy(PIX, alice, address(btc), 510e6, 0);
        assertEq(btc.balanceOf(alice), 105_263, "second webhook must not buy again");
    }

    function test_RevertWhen_PriceMovedBeyondMinOut_NothingHappens() public {
        vm.expectRevert(abi.encodeWithSelector(MockDexAdapter.Slippage.selector, 105_263, 110_000));
        _buy(PIX, alice, address(btc), 510e6, 110_000);
        assertFalse(onRamp.settled(PIX), "a failed purchase can be retried after a refund");
        assertEq(brl.totalSupply(), 0, "no BRLx left minted");
        assertEq(btc.balanceOf(alice), 0);
    }

    function test_BuyFundSharesAtNav() public {
        // R$ 510,00 -> US$ 100 -> 100 / 10,20 = 9,803921 shares
        uint256 shares = _buy(PIX, alice, address(fund), 510e6, 9.8e6);
        assertEq(shares, 9_803_921);
        assertEq(fund.balanceOf(alice), 9_803_921);
        assertEq(usd.balanceOf(address(fund)), 100e6, "fund holds the USD reserve");
        _assertRoutersEmpty();
    }

    function test_RevertWhen_FundSharesBelowMinOut() public {
        vm.expectRevert(abi.encodeWithSelector(OnRampRouter.InsufficientOutput.selector, 9_803_921, 10e6));
        _buy(PIX, alice, address(fund), 510e6, 10e6);
    }

    function test_RevertWhen_CallerIsNotTheIssuer() public {
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, alice, CotaRoles.ISSUER_ROLE
            )
        );
        vm.prank(alice);
        onRamp.settleBuy(PIX, alice, address(btc), 510e6, 0);
    }

    function test_RevertWhen_AssetIsUnknown() public {
        vm.expectRevert(abi.encodeWithSelector(AssetRoutes.UnknownAsset.selector, address(usd)));
        _buy(PIX, alice, address(usd), 510e6, 0);
    }

    function test_RevertWhen_RouteDoesNotStartInBrl() public {
        bytes memory bad = abi.encodePacked(address(usd), FEE, address(btc));
        bytes memory back = abi.encodePacked(address(btc), FEE, address(brl));
        vm.expectRevert(AssetRoutes.InvalidRoute.selector);
        onRamp.setRoute(address(btc), AssetRoutes.Kind.Dex, bad, back);
    }

    function testFuzz_BuyNeverLeavesBalanceInTheRouter(uint256 brlAmount) public {
        brlAmount = bound(brlAmount, 10e6, 1_000_000e6);
        _buy(PIX, alice, address(btc), brlAmount, 0);
        _assertRoutersEmpty();
        assertGt(btc.balanceOf(alice), 0);
    }
}

contract OffRampRouterTest is RoutersFixture {
    bytes32 internal constant TEXT = keccak256("Voce autoriza vender 0,00105263 Bitcoin ...");

    function setUp() public override {
        super.setUp();
        _buy(keccak256("pix-1"), alice, address(btc), 510e6, 0);
        _buy(keccak256("pix-2"), alice, address(fund), 510e6, 0);
    }

    function test_SellBitcoinBurnsBrlAndEmitsTheRequest() public {
        uint256 supplyBefore = brl.totalSupply();
        vm.startPrank(alice);
        btc.approve(address(offRamp), 105_263);
        bytes32 expectedId = keccak256(abi.encode(block.chainid, address(offRamp), alice, uint256(0)));
        vm.expectEmit(address(offRamp));
        emit OffRampRouter.SellRequested(expectedId, alice, address(btc), 105_263, 509_999_235, TEXT);
        (bytes32 id, uint256 brlOut) = offRamp.sell(address(btc), 105_263, 500e6, TEXT, block.timestamp + 10 minutes);
        vm.stopPrank();

        assertEq(id, expectedId);
        assertEq(brlOut, 509_999_235);
        assertEq(btc.balanceOf(alice), 0);
        assertEq(brl.totalSupply(), supplyBefore, "minted by the DEX, then burned by the router");
        _assertRoutersEmpty();
    }

    function test_SellFundSharesRedeemsAtNav() public {
        vm.startPrank(alice);
        fund.approve(address(offRamp), 9_803_921);
        (, uint256 brlOut) = offRamp.sell(address(fund), 9_803_921, 500e6, TEXT, block.timestamp + 10 minutes);
        vm.stopPrank();
        // 9,803921 shares * 10,20 = US$ 99,999994 -> R$ 509,99996
        assertEq(brlOut, 509_999_969);
        assertEq(fund.balanceOf(alice), 0);
        _assertRoutersEmpty();
    }

    function test_RevertWhen_DeadlinePassed() public {
        vm.startPrank(alice);
        btc.approve(address(offRamp), 105_263);
        uint256 deadline = block.timestamp + 10 minutes;
        vm.warp(deadline + 1);
        vm.expectRevert(abi.encodeWithSelector(OffRampRouter.Expired.selector, deadline));
        offRamp.sell(address(btc), 105_263, 0, TEXT, deadline);
        vm.stopPrank();
    }

    function test_RevertWhen_SalePriceBelowMinimum() public {
        vm.startPrank(alice);
        btc.approve(address(offRamp), 105_263);
        vm.expectRevert(abi.encodeWithSelector(MockDexAdapter.Slippage.selector, 509_999_235, 520e6));
        offRamp.sell(address(btc), 105_263, 520e6, TEXT, block.timestamp + 10 minutes);
        vm.stopPrank();
        assertEq(btc.balanceOf(alice), 105_263, "nothing left the account");
    }

    function test_RequestIdsAreUniquePerSale() public {
        vm.startPrank(alice);
        btc.approve(address(offRamp), 105_263);
        (bytes32 a,) = offRamp.sell(address(btc), 50_000, 0, TEXT, block.timestamp + 1);
        (bytes32 b,) = offRamp.sell(address(btc), 50_000, 0, TEXT, block.timestamp + 1);
        vm.stopPrank();
        assertTrue(a != b);
    }
}

contract FundSharesTest is RoutersFixture {
    function test_RevertWhen_NavIsStale() public {
        vm.warp(block.timestamp + 1 days + 1);
        vm.expectRevert();
        _buy(keccak256("pix"), alice, address(fund), 510e6, 0);
    }

    function test_PublishedNavIsUsed() public {
        fund.grantRole(CotaRoles.NAV_PUBLISHER_ROLE, address(this));
        fund.publishNav(20e6);
        uint256 shares = _buy(keccak256("pix"), alice, address(fund), 510e6, 0);
        assertEq(shares, 5e6);
    }

    function test_RevertWhen_NotRouter() public {
        vm.expectRevert();
        vm.prank(alice);
        fund.subscribe(alice, 1e6);
    }
}
