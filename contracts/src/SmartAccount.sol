// SPDX-License-Identifier: MIT
pragma solidity ^0.8.23;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";


// ─────────────────────────────────────────────────────────────────────────────
// INTERFACE ERC-4337 v0.7
//
// On définit ici la structure PackedUserOperation telle qu'attendue par
// l'EntryPoint v0.7. "Packed" signifie que certains champs (gas limits,
// fees) sont compressés dans un bytes32 pour économiser du calldata.
// ─────────────────────────────────────────────────────────────────────────────
struct PackedUserOperation {
    address sender;           // adresse du smart account qui émet l'opération
    uint256 nonce;            // protection anti-replay (comme dans les tx classiques)
    bytes initCode;           // bytecode pour déployer le compte si pas encore déployé
    bytes callData;           // ce que le compte doit exécuter (appel à execute())
    bytes32 accountGasLimits; // verificationGasLimit + callGasLimit (compressés)
    uint256 preVerificationGas;
    bytes32 gasFees;          // maxFeePerGas + maxPriorityFeePerGas (compressés)
    bytes paymasterAndData;   // paymaster optionnel (sponsor de gas)
    bytes signature;          // signature du owner ou d'une session key
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERFACE IAccount
//
// Tout smart account ERC-4337 DOIT implémenter cette interface.
// L'EntryPoint appelle validateUserOp() pour savoir si l'opération est légitime
// avant de l'exécuter.
// ─────────────────────────────────────────────────────────────────────────────
interface IAccount {
    function validateUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 missingAccountFunds
    ) external returns (uint256 validationData);
}

// ─────────────────────────────────────────────────────────────────────────────
// CONTRAT PRINCIPAL : SmartAccount
//
// Ce contrat EST le portefeuille. Au lieu d'un EOA (clé privée classique),
// c'est un contrat qui valide lui-même ses transactions selon ses propres règles.
// ─────────────────────────────────────────────────────────────────────────────
contract SmartAccount is IAccount {
    using ECDSA for bytes32;

    // ── Constantes de validation (standard ERC-4337) ───────────────────────
    // L'EntryPoint attend ces valeurs précises en retour de validateUserOp()
    uint256 constant SIG_VALIDATION_SUCCESS = 0;
    uint256 constant SIG_VALIDATION_FAILED  = 1;

    // ── État du compte ─────────────────────────────────────────────────────
    address public immutable ENTRY_POINT; // l'EntryPoint officiel v0.7
    address public owner;               // le propriétaire du compte

    // Une session key est une adresse temporaire autorisée à agir à la place
    // du owner, mais avec des droits limités.
    struct SessionKey {
        bool    active;             // la clé est-elle encore valide ?
        uint256 expiry;             // timestamp Unix d'expiration (0 = sans limite)
        bytes4[] allowedSelectors;  // sélecteurs de fonctions autorisés (ex: increment())
    }
    mapping(address => SessionKey) public sessionKeys;

    // ── Événements (obligatoires selon le sujet) ───────────────────────────
    event SessionKeyAdded(address indexed key, uint256 expiry);
    event SessionKeyRevoked(address indexed key);

    // ── Erreurs custom (plus lisibles que require avec string) ────────────
    error NotOwner();
    error NotEntryPoint();
    error CallFailed(bytes reason);

    // ── Modificateurs ──────────────────────────────────────────────────────
    modifier onlyOwner() {
        _onlyOwner();
        _;
    }
    function _onlyOwner() internal view {
        // address(this) : le SmartAccount s'appelle lui-même via execute()
        // Ce cas ne peut arriver qu'après validation du owner par l'EntryPoint
        if (msg.sender != owner && msg.sender != address(this)) revert NotOwner();
    }

    modifier onlyEntryPoint() {
        _onlyEntryPoint();
        _;
    }
    function _onlyEntryPoint() internal view {
        if (msg.sender != ENTRY_POINT) revert NotEntryPoint();
    }


    // ── Constructeur ───────────────────────────────────────────────────────
    // Appelé une seule fois lors du déploiement (par la factory)
    constructor(address _owner, address _entryPoint) {
        owner      = _owner;
        ENTRY_POINT = _entryPoint;
    }

    // ─────────────────────────────────────────────────────────────────────────
    // validateUserOp — LE CŒUR DU CONTRAT
    //
    // L'EntryPoint appelle cette fonction AVANT d'exécuter quoi que ce soit.
    // Elle doit répondre : "cette UserOperation est-elle signée par quelqu'un
    // d'autorisé ?"
    //
    // Flux :
    //   1. On rembourse l'EntryPoint si le compte n'a pas assez de fonds
    //   2. On reconstruit le hash signable (EIP-191)
    //   3. On tente de récupérer le signataire depuis la signature
    //   4. Si c'est le owner → succès immédiat
    //   5. Sinon, on vérifie si c'est une session key valide
    // ─────────────────────────────────────────────────────────────────────────
    function validateUserOp(
        PackedUserOperation calldata userOp,
        bytes32 userOpHash,
        uint256 missingAccountFunds
    ) external override onlyEntryPoint returns (uint256 validationData) {

        // Étape 1 : payer l'EntryPoint pour qu'il avance le gas si nécessaire
        if (missingAccountFunds > 0) {
            (bool ok,) = payable(ENTRY_POINT).call{value: missingAccountFunds}("");
            (ok); // on ignore le retour, l'EntryPoint gère l'échec
        }

        // Étape 2 : l'userOpHash est déjà un hash brut — on l'enveloppe au
        // format EIP-191 ("\x19Ethereum Signed Message:\n32") pour correspondre
        // à ce que MetaMask/ethers.js produit lors du signMessage()
        bytes32 ethHash = MessageHashUtils.toEthSignedMessageHash(userOpHash);

        // Étape 3 : ecrecover — retrouve l'adresse qui a produit cette signature
        address recovered = ethHash.recover(userOp.signature);

        // Étape 4 : vérification owner (ECDSA classique)
        if (recovered == owner) {
            return SIG_VALIDATION_SUCCESS; // 0 = valide
        }

        // Étape 5 : vérification session key
        return _validateSessionKey(recovered, userOp.callData);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // execute — appelé par l'EntryPoint APRÈS validation réussie
    //
    // C'est ici que l'action réelle se produit : le smart account appelle
    // le contrat cible (ex: Counter.increment()) au nom de l'utilisateur.
    // ─────────────────────────────────────────────────────────────────────────
    function execute(
        address target,
        uint256 value,
        bytes calldata data
    ) external onlyEntryPoint {
        (bool success, bytes memory result) = target.call{value: value}(data);
        if (!success) revert CallFailed(result);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Gestion des session keys
    // ─────────────────────────────────────────────────────────────────────────

    /// @notice Le owner ajoute une session key avec une expiry et des sélecteurs autorisés
    /// @param key      adresse de la session key (un second wallet, ou une keypair in-browser)
    /// @param expiry   timestamp Unix après lequel la clé est invalide (0 = pas de limite)
    /// @param selectors  liste de bytes4 — les seules fonctions que la clé peut appeler
    function addSessionKey(
        address key,
        uint256 expiry,
        bytes4[] calldata selectors
    ) external onlyOwner {
        sessionKeys[key] = SessionKey({
            active:           true,
            expiry:           expiry,
            allowedSelectors: selectors
        });
        emit SessionKeyAdded(key, expiry);
    }

    /// @notice Le owner révoque immédiatement une session key
    function revokeSessionKey(address key) external onlyOwner {
        sessionKeys[key].active = false;
        emit SessionKeyRevoked(key);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // Fonctions internes
    // ─────────────────────────────────────────────────────────────────────────

    /// @dev Vérifie qu'une session key est active, non expirée, et que le
    /// sélecteur appelé fait partie de ses droits.
    function _validateSessionKey(
        address recovered,
        bytes calldata callData
    ) internal view returns (uint256) {
        SessionKey storage sk = sessionKeys[recovered];

        // La clé doit exister et être active
        if (!sk.active) return SIG_VALIDATION_FAILED;

        // La clé ne doit pas avoir expiré
        if (sk.expiry != 0 && block.timestamp > sk.expiry) return SIG_VALIDATION_FAILED;

        // Extraire le sélecteur de la fonction cible depuis le callData de execute()
        // Structure du callData : execute(address,uint256,bytes)
        //   [0:4]     = sélecteur de execute()
        //   [4:36]    = target (address paddée à 32 bytes)
        //   [36:68]   = value (uint256)
        //   [68:100]  = offset vers le bytes `data`
        //   [100:132] = longueur du bytes `data`
        //   [132:136] = les 4 premiers bytes de `data` = sélecteur de la fonction cible
        if (callData.length < 136) return SIG_VALIDATION_FAILED;
        bytes4 innerSelector = bytes4(callData[132:136]);

        // Vérifier que ce sélecteur est dans la liste blanche de la session key
        bytes4[] storage allowed = sk.allowedSelectors;
        for (uint256 i = 0; i < allowed.length; i++) {
            if (allowed[i] == innerSelector) {
                // Succès — encoder l'expiry dans le validationData si elle existe
                // Format : validUntil (6 bytes) | validAfter (6 bytes) | sigAuthorizer (20 bytes)
                // Si expiry = 0, on retourne juste 0 (succès sans limite de temps)
                if (sk.expiry != 0) {
                    return uint256(sk.expiry) << 160;
                }
                return SIG_VALIDATION_SUCCESS;
            }
        }

        return SIG_VALIDATION_FAILED; // sélecteur non autorisé
    }

    // Permet au compte de recevoir de l'ETH (pour payer le gas)
    receive() external payable {}
}
