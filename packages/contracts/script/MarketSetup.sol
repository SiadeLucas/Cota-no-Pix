// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {CotaRoles} from "../src/CotaRoles.sol";
import {ISwapRouter02} from "../src/dex/ISwapRouter02.sol";
import {UniswapV3Adapter} from "../src/dex/UniswapV3Adapter.sol";
import {FundShares} from "../src/fund/FundShares.sol";
import {AssetRoutes} from "../src/router/AssetRoutes.sol";
import {OffRampRouter} from "../src/router/OffRampRouter.sol";
import {OnRampRouter} from "../src/router/OnRampRouter.sol";
import {MockToken} from "../src/tokens/MockToken.sol";

/// @notice Minimal interface of Uniswap V3's NonfungiblePositionManager.
interface INonfungiblePositionManager {
    struct MintParams {
        address token0;
        address token1;
        uint24 fee;
        int24 tickLower;
        int24 tickUpper;
        uint256 amount0Desired;
        uint256 amount1Desired;
        uint256 amount0Min;
        uint256 amount1Min;
        address recipient;
        uint256 deadline;
    }

    function createAndInitializePoolIfNecessary(address token0, address token1, uint24 fee, uint160 sqrtPriceX96)
        external
        payable
        returns (address pool);

    function mint(MintParams calldata params)
        external
        payable
        returns (uint256 tokenId, uint128 liquidity, uint256 amount0, uint256 amount1);

    function factory() external view returns (address);
}

/// @title MarketSetup
/// @notice Deploys the Cota no Pix market on top of the official Uniswap V3 contracts:
///         fictitious tokens, the fund, the adapter, both routers, seeded pools and asset routes.
///         Shared by the deploy script and the fork tests, so both exercise the same setup.
abstract contract MarketSetup {
    // Official Uniswap V3 deployment on Base Sepolia (chain 84532).
    address internal constant SWAP_ROUTER_02 = 0x94cC0AaC535CCDB3C01d6787D6413C739ae12bc4;
    address internal constant QUOTER_V2 = 0xC5290058841028F1614F3A6F0F5816cAd0df5E27;
    address internal constant POSITION_MANAGER = 0x27F971cb582BF9E50F397e4d29a5C7A34f11faA2;

    uint24 internal constant FEE = 3000;
    int24 internal constant MIN_TICK = -887_220; // full range for tick spacing 60
    int24 internal constant MAX_TICK = 887_220;

    struct Market {
        MockToken brl;
        MockToken usd;
        MockToken btc;
        MockToken eth;
        MockToken bnb;
        FundShares fund;
        UniswapV3Adapter adapter;
        OnRampRouter onRamp;
        OffRampRouter offRamp;
    }

    /// @param admin   holds every admin role (the deployer)
    /// @param issuer  service allowed to call settleBuy
    function _deployMarket(address admin, address issuer) internal returns (Market memory m) {
        m.brl = new MockToken("Real digital", "BRLx", 6, admin);
        m.usd = new MockToken("Dolar digital", "USDx", 6, admin);
        m.btc = new MockToken("Bitcoin", "BTC", 8, admin);
        m.eth = new MockToken("Ethereum", "ETH", 18, admin);
        m.bnb = new MockToken("BNB", "BNB", 18, admin);
        m.fund = new FundShares(m.usd, 10.2e6, 7 days, admin);
        m.adapter = new UniswapV3Adapter(ISwapRouter02(SWAP_ROUTER_02));
        m.onRamp = new OnRampRouter(m.brl, m.adapter, m.fund, admin);
        m.offRamp = new OffRampRouter(m.brl, m.adapter, m.fund, admin);

        m.brl.grantRole(CotaRoles.MINTER_ROLE, address(m.onRamp));
        m.fund.grantRole(CotaRoles.ROUTER_ROLE, address(m.onRamp));
        m.fund.grantRole(CotaRoles.ROUTER_ROLE, address(m.offRamp));
        m.fund.grantRole(CotaRoles.NAV_PUBLISHER_ROLE, admin);
        m.onRamp.grantRole(CotaRoles.ISSUER_ROLE, issuer);
        m.onRamp.grantRole(CotaRoles.ROUTE_ADMIN_ROLE, admin);
        m.offRamp.grantRole(CotaRoles.ROUTE_ADMIN_ROLE, admin);

        // Reference prices: US$ 1 = R$ 5,10 · BTC US$ 95.000 · ETH US$ 3.400 · BNB US$ 650
        _seedPool(m, m.brl, 5_100_000e6, m.usd, 1_000_000e6, admin);
        _seedPool(m, m.usd, 950_000e6, m.btc, 10e8, admin);
        _seedPool(m, m.usd, 340_000e6, m.eth, 100e18, admin);
        _seedPool(m, m.usd, 65_000e6, m.bnb, 100e18, admin);

        _setRoutes(m, address(m.btc), AssetRoutes.Kind.Dex, _hop2(m, m.btc), _hop2Back(m, m.btc));
        _setRoutes(m, address(m.eth), AssetRoutes.Kind.Dex, _hop2(m, m.eth), _hop2Back(m, m.eth));
        _setRoutes(m, address(m.bnb), AssetRoutes.Kind.Dex, _hop2(m, m.bnb), _hop2Back(m, m.bnb));
        bytes memory toUsd = abi.encodePacked(address(m.brl), FEE, address(m.usd));
        bytes memory fromUsd = abi.encodePacked(address(m.usd), FEE, address(m.brl));
        _setRoutes(m, address(m.usd), AssetRoutes.Kind.Dex, toUsd, fromUsd);
        _setRoutes(m, address(m.fund), AssetRoutes.Kind.Fund, toUsd, fromUsd);
    }

    function _hop2(Market memory m, MockToken asset) private pure returns (bytes memory) {
        return abi.encodePacked(address(m.brl), FEE, address(m.usd), FEE, address(asset));
    }

    function _hop2Back(Market memory m, MockToken asset) private pure returns (bytes memory) {
        return abi.encodePacked(address(asset), FEE, address(m.usd), FEE, address(m.brl));
    }

    function _setRoutes(Market memory m, address asset, AssetRoutes.Kind kind, bytes memory path, bytes memory back)
        private
    {
        m.onRamp.setRoute(asset, kind, path, back);
        m.offRamp.setRoute(asset, kind, path, back);
    }

    /// Creates the pool at the price implied by the two amounts and adds full-range liquidity.
    function _seedPool(Market memory, MockToken a, uint256 amountA, MockToken b, uint256 amountB, address admin)
        private
    {
        (MockToken t0, uint256 a0, MockToken t1, uint256 a1) =
            address(a) < address(b) ? (a, amountA, b, amountB) : (b, amountB, a, amountA);

        INonfungiblePositionManager npm = INonfungiblePositionManager(POSITION_MANAGER);
        npm.createAndInitializePoolIfNecessary(address(t0), address(t1), FEE, sqrtPriceX96(a0, a1));

        // The admin mints the pool liquidity to itself (calls come from the admin, in the
        // deploy script's broadcast and in the tests alike), then hands it to the pool.
        t0.grantRole(CotaRoles.MINTER_ROLE, admin);
        t1.grantRole(CotaRoles.MINTER_ROLE, admin);
        t0.mint(admin, a0);
        t1.mint(admin, a1);
        IERC20(address(t0)).approve(POSITION_MANAGER, a0);
        IERC20(address(t1)).approve(POSITION_MANAGER, a1);
        npm.mint(
            INonfungiblePositionManager.MintParams({
                token0: address(t0),
                token1: address(t1),
                fee: FEE,
                tickLower: MIN_TICK,
                tickUpper: MAX_TICK,
                amount0Desired: a0,
                amount1Desired: a1,
                amount0Min: 0,
                amount1Min: 0,
                recipient: admin,
                deadline: block.timestamp + 1 hours
            })
        );
    }

    /// sqrt(amount1 / amount0) in Q64.96, the price Uniswap V3 pools are initialized with.
    function sqrtPriceX96(uint256 amount0, uint256 amount1) internal pure returns (uint160) {
        return uint160(Math.sqrt(Math.mulDiv(amount1, 1 << 192, amount0)));
    }
}
