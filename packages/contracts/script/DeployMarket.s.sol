// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script} from "forge-std/Script.sol";
import {stdJson} from "forge-std/StdJson.sol";
import {MarketSetup} from "./MarketSetup.sol";

/// @notice Deploys the Cota no Pix market to Base Sepolia and writes deployments/base-sepolia.json.
/// Simulate:  forge script script/DeployMarket.s.sol --fork-url $BASE_SEPOLIA_RPC_URL
/// Broadcast: add --broadcast with a testnet-only key (never commit it).
/// DRY_RUN=true skips writing the JSON. ISSUER_ADDRESS (optional) is the issuer-worker account; defaults to the deployer.
contract DeployMarket is Script, MarketSetup {
    using stdJson for string;

    function run() external returns (Market memory m) {
        address issuer = vm.envOr("ISSUER_ADDRESS", msg.sender);

        vm.startBroadcast();
        m = _deployMarket(msg.sender, issuer);
        vm.stopBroadcast();

        string memory key = "market";
        key.serialize("chainId", block.chainid);
        key.serialize("swapRouter02", SWAP_ROUTER_02);
        key.serialize("quoterV2", QUOTER_V2);
        key.serialize("issuer", issuer);
        key.serialize("brl", address(m.brl));
        key.serialize("usd", address(m.usd));
        key.serialize("btc", address(m.btc));
        key.serialize("eth", address(m.eth));
        key.serialize("bnb", address(m.bnb));
        key.serialize("fund", address(m.fund));
        key.serialize("adapter", address(m.adapter));
        key.serialize("onRamp", address(m.onRamp));
        string memory json = key.serialize("offRamp", address(m.offRamp));
        // A dry run (simulation) must not overwrite the real deployment addresses.
        if (!vm.envOr("DRY_RUN", false)) {
            json.write(string.concat(vm.projectRoot(), "/deployments/base-sepolia.json"));
        }
    }
}
