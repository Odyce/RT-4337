// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {Script, console} from "forge-std/Script.sol";
import {Counter} from "../src/Counter.sol";
import {SmartAccountFactory} from "../src/SmartAccountFactory.sol";

// ─────────────────────────────────────────────────────────────────────────────
// Script de déploiement Foundry
//
// Un "script" Foundry est un contrat Solidity spécial qui s'exécute en dehors
// de la blockchain (off-chain), mais qui peut broadcaster des transactions
// réelles via --broadcast.
//
// Flux d'exécution :
//   1. forge charge le .env et injecte les variables
//   2. vm.startBroadcast() → toutes les transactions suivantes sont signées
//      et envoyées sur le réseau avec PRIVATE_KEY
//   3. On déploie Counter, puis SmartAccountFactory
//   4. console.log() affiche les adresses → à noter pour le frontend
// ─────────────────────────────────────────────────────────────────────────────
contract DeployScript is Script {

    // Adresse EntryPoint v0.7 (constante officielle ERC-4337)
    address constant ENTRY_POINT = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;

    function run() external {
        // Récupère la clé privée depuis .env et démarre la signature des tx
        uint256 deployerKey = vm.envUint("PRIVATE_KEY");
        vm.startBroadcast(deployerKey);

        // Déploiement du Counter (contrat cible de la démo)
        Counter counter = new Counter();
        console.log("Counter deployed at:        ", address(counter));

        // Déploiement de la Factory (qui déploiera les SmartAccounts)
        SmartAccountFactory factory = new SmartAccountFactory(ENTRY_POINT);
        console.log("SmartAccountFactory at:     ", address(factory));

        // Affiche l'adresse contrefactuelle du premier SmartAccount
        // (owner = adresse du deployer, salt = 0)
        address deployer = vm.addr(deployerKey);
        address predicted = factory.getAddress(deployer, 0);
        console.log("Predicted SmartAccount at:  ", predicted);

        vm.stopBroadcast();
    }
}
