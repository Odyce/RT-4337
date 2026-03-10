// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {SmartAccount} from "./SmartAccount.sol";

// ─────────────────────────────────────────────────────────────────────────────
// SmartAccountFactory
//
// Ce contrat déploie des SmartAccount via CREATE2, ce qui permet de connaître
// l'adresse du compte AVANT même de le déployer ("adresse contrefactuelle").
//
// Pourquoi CREATE2 ?
//   - CREATE classique : adresse = f(deployerAddress, nonce) → imprévisible
//   - CREATE2          : adresse = f(deployerAddress, salt, bytecode) → déterministe
//
// Dans ERC-4337, l'utilisateur inclut l'adresse de son futur compte dans la
// UserOperation (champ `sender`) et le bytecode de déploiement (champ `initCode`).
// L'EntryPoint appelle la factory, qui déploie le compte à l'adresse prévue.
// Tout ça sans que l'utilisateur ait eu à faire une transaction préalable.
// ─────────────────────────────────────────────────────────────────────────────
contract SmartAccountFactory {

    // L'adresse de l'EntryPoint v0.7, passée à chaque SmartAccount déployé
    address public immutable ENTRY_POINT;

    constructor(address _entryPoint) {
        ENTRY_POINT = _entryPoint;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // createAccount — déploie un SmartAccount via CREATE2
    //
    // Idempotent : si le compte existe déjà (même owner + même salt),
    // on retourne simplement son adresse sans re-déployer.
    // C'est important car l'EntryPoint peut appeler initCode plusieurs fois.
    //
    // @param owner  le propriétaire du nouveau SmartAccount
    // @param salt   un nombre arbitraire pour différencier les comptes d'un même owner
    // @return account  l'adresse du SmartAccount (déployé ou déjà existant)
    // ─────────────────────────────────────────────────────────────────────────
    function createAccount(
        address owner,
        uint256 salt
    ) external returns (SmartAccount account) {

        // On calcule d'abord l'adresse contrefactuelle
        address predicted = getAddress(owner, salt);

        // Si le contrat existe déjà à cette adresse, on le retourne directement
        // (extcodesize > 0 signifie qu'il y a du bytecode à cette adresse)
        if (predicted.code.length > 0) {
            return SmartAccount(payable(predicted));
        }

        // Sinon, on déploie avec CREATE2
        // Le salt final combine owner + salt pour éviter les collisions entre owners
        bytes32 create2Salt;
        assembly {
            mstore(0x00, owner)  // écrit owner en mémoire à la position 0x00 (32 bytes)
            mstore(0x20, salt)   // écrit salt juste après, à 0x20 (32 bytes)
            create2Salt := keccak256(0x00, 0x40) // hash les 64 bytes (0x40) à partir de 0x00
        }

        account = new SmartAccount{salt: create2Salt}(owner, ENTRY_POINT);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // getAddress — calcule l'adresse contrefactuelle SANS déployer
    //
    // Le frontend appelle cette fonction pour afficher l'adresse du smart account
    // avant même qu'il soit déployé. L'utilisateur peut y envoyer des fonds,
    // puis déclencher le déploiement via une UserOperation avec initCode.
    //
    // La formule CREATE2 est :
    //   address = keccak256(0xff ++ factory ++ salt ++ keccak256(initBytecode))[12:]
    //
    // @param owner  le futur propriétaire
    // @param salt   le même salt que celui passé à createAccount()
    // @return l'adresse du SmartAccount s'il était déployé maintenant
    // ─────────────────────────────────────────────────────────────────────────
    function getAddress(
        address owner,
        uint256 salt
    ) public view returns (address) {

        bytes32 create2Salt;
        assembly {
            mstore(0x00, owner)  // écrit owner en mémoire à la position 0x00 (32 bytes)
            mstore(0x20, salt)   // écrit salt juste après, à 0x20 (32 bytes)
            create2Salt := keccak256(0x00, 0x40) // hash les 64 bytes (0x40) à partir de 0x00
        }


        // Le bytecode de déploiement = bytecode du contrat + arguments du constructeur encodés
        bytes memory initCode = abi.encodePacked(
            type(SmartAccount).creationCode,
            abi.encode(owner, ENTRY_POINT)
        );

        // Reproduction manuelle de la formule CREATE2 d'Ethereum
        return address(uint160(uint256(keccak256(abi.encodePacked(
            bytes1(0xff),   // préfixe obligatoire CREATE2
            address(this),  // adresse de la factory
            create2Salt,    // salt
            keccak256(initCode) // hash du bytecode de déploiement
        )))));
    }
}
