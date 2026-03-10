// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

// ─────────────────────────────────────────────────────────────────────────────
// Counter — contrat cible de démonstration
//
// C'est le contrat avec lequel le SmartAccount va interagir dans la démo.
// Chaque smart account a son propre compteur (mapping address => uint256).
//
// Pourquoi un Counter plutôt qu'un ERC-20 ?
//   - Plus simple à vérifier visuellement pendant la démo
//   - Le sélecteur increment() est facile à whitelister dans une session key
//   - getCount() permet d'afficher l'état dans le frontend sans event
// ─────────────────────────────────────────────────────────────────────────────
contract Counter {

    // Chaque adresse (= chaque smart account) a son propre compteur
    mapping(address => uint256) private _counts;

    // Émis à chaque incrément — utile pour le frontend et l'indexer
    event Incremented(address indexed account, uint256 newCount);

    // ─────────────────────────────────────────────────────────────────────────
    // increment — la fonction principale de la démo
    //
    // msg.sender sera l'adresse du SmartAccount (pas le owner ni l'EntryPoint),
    // car c'est SmartAccount.execute() qui appelle cette fonction.
    // Chaque appel incrémente le compteur du smart account appelant.
    // ─────────────────────────────────────────────────────────────────────────
    function increment() external {
        uint256 newCount = ++_counts[msg.sender];
        emit Incremented(msg.sender, newCount);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // getCount — lecture du compteur d'un compte donné
    //
    // view = ne modifie pas l'état, gratuit à appeler (pas de gas)
    // Le frontend appelle cette fonction pour afficher la valeur courante.
    // ─────────────────────────────────────────────────────────────────────────
    function getCount(address account) external view returns (uint256) {
        return _counts[account];
    }
}
