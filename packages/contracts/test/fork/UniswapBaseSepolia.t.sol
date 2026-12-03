// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ISwapRouter02} from "../../src/dex/ISwapRouter02.sol";
import {MarketSetup, INonfungiblePositionManager} from "../../script/MarketSetup.sol";

/// @notice Runs the real flow against the official Uniswap V3 contracts on a Base Sepolia fork.
/// Skipped unless BASE_SEPOLIA_RPC_URL is set (`pnpm forge:test:fork` sets the public RPC).
contract UniswapBaseSepoliaForkTest is Test, MarketSetup {
    Market internal m;
    address internal issuer = makeAddr("issuer");
    address internal alice = makeAddr("alice");

    function setUp() public {
        string memory rpc = vm.envOr("BASE_SEPOLIA_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(rpc);
        assertEq(block.chainid, 84_532, "not Base Sepolia");
        m = _deployMarket(address(this), issuer);
    }

    function test_OfficialUniswapContractsAreDeployed() public view {
        assertGt(SWAP_ROUTER_02.code.length, 0, "SwapRouter02");
        assertGt(QUOTER_V2.code.length, 0, "QuoterV2");
        assertGt(POSITION_MANAGER.code.length, 0, "NonfungiblePositionManager");
        assertEq(
            ISwapRouter02(SWAP_ROUTER_02).factory(),
            INonfungiblePositionManager(POSITION_MANAGER).factory(),
            "router and position manager use the same factory"
        );
    }

    function test_OnePixBuysBitcoinThroughUniswap() public {
        // R$ 510,00 -> US$ ~99,70 (0,3% fee) -> BTC ~0,0010463 (another 0,3% fee)
        vm.prank(issuer);
        uint256 out = m.onRamp.settleBuy(keccak256("pix-1"), alice, address(m.btc), 510e6, 104_000);
        assertEq(m.btc.balanceOf(alice), out);
        assertApproxEqRel(out, 104_632, 0.005e18);
        assertEq(m.brl.balanceOf(address(m.onRamp)), 0);
        assertEq(m.btc.balanceOf(address(m.adapter)), 0);
    }

    function test_OnePixBuysFundSharesAtNav() public {
        vm.prank(issuer);
        uint256 shares = m.onRamp.settleBuy(keccak256("pix-2"), alice, address(m.fund), 510e6, 9.7e6);
        // US$ ~99,70 / 10,20 = ~9,7745 shares
        assertApproxEqRel(shares, 9_774_500, 0.005e18);
        assertEq(m.fund.balanceOf(alice), shares);
    }

    function test_RevertWhen_PriceProtectionIsExceeded() public {
        vm.prank(issuer);
        vm.expectRevert();
        m.onRamp.settleBuy(keccak256("pix-3"), alice, address(m.btc), 510e6, 106_000);
        assertFalse(m.onRamp.settled(keccak256("pix-3")));
    }

    function test_SellBitcoinBackToBrl() public {
        vm.prank(issuer);
        uint256 bought = m.onRamp.settleBuy(keccak256("pix-4"), alice, address(m.btc), 510e6, 0);

        uint256 supplyBefore = m.brl.totalSupply();
        vm.startPrank(alice);
        m.btc.approve(address(m.offRamp), bought);
        (, uint256 brlOut) =
            m.offRamp.sell(address(m.btc), bought, 500e6, keccak256("frase"), block.timestamp + 10 minutes);
        vm.stopPrank();

        // Round trip pays four 0,3% fees: ~R$ 503,90
        assertApproxEqRel(brlOut, 503_900_000, 0.005e18);
        assertEq(m.btc.balanceOf(alice), 0);
        assertEq(m.brl.totalSupply(), supplyBefore - brlOut, "sold BRLx is burned");
    }

    function test_BuyIsFastEnough_OneTransaction() public {
        uint256 gasBefore = gasleft();
        vm.prank(issuer);
        m.onRamp.settleBuy(keccak256("pix-5"), alice, address(m.eth), 510e6, 0);
        uint256 used = gasBefore - gasleft();
        // A two-hop purchase fits comfortably in one Base block.
        assertLt(used, 600_000);
    }
}
