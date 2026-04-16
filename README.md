# RT-4337 — ERC-4337 Smart Account + EVM Indexer

> Projet de rattrapage Blockchain — Smart Account avec session keys + indexer d'événements ERC-4337.

## Architecture

```
RT-4337/
├── contracts/    Solidity (Foundry) — SmartAccount, Factory, Counter
├── frontend/     React + TypeScript (Vite) — UI Owner / Session Key / Indexer
└── indexer/      Node.js + TypeScript — Backend qui indexe les events EntryPoint v0.7
```

**EntryPoint v0.7 :** `0x0000000071727De22E5E9d8BAf0edAc6f37da032`

## Prérequis

- **WSL** (Ubuntu) ou Linux
- **Node.js** ≥ 18 (via nvm recommandé)
- **Foundry** (`curl -L https://foundry.paradigm.xyz | bash && foundryup`)
- **MetaMask** configuré sur Sepolia
- Comptes gratuits : [Alchemy](https://dashboard.alchemy.com/) (Sepolia + Mainnet) + [Pimlico](https://dashboard.pimlico.io/)

---

## 1. Smart Contracts

```bash
cd contracts
cp .env.example .env
# Remplis PRIVATE_KEY, RPC_URL (Alchemy Sepolia), ETHERSCAN_API_KEY
```

```bash
# Compiler
forge build

# Tester (3 tests Counter)
forge test

# Déployer sur Sepolia
source .env
forge script script/Deploy.s.sol --rpc-url $RPC_URL --private-key $PRIVATE_KEY --broadcast
```

Les adresses déployées s'affichent dans la console. Note-les pour le frontend.

### Déploiement du SmartAccount

Le SmartAccount est déployé via un appel direct à la factory (la factory custom n'est pas whitelistée ERC-7562 par Pimlico) :

```bash
# Déployer le SmartAccount
cast send <FACTORY_ADDRESS> "createAccount(address,uint256)" $(cast wallet address --private-key $PRIVATE_KEY) 0 --rpc-url $RPC_URL --private-key $PRIVATE_KEY

# Financer le SmartAccount (pour payer le gas des UserOps)
cast send <SMART_ACCOUNT_ADDRESS> --value 0.05ether --rpc-url $RPC_URL --private-key $PRIVATE_KEY
```

---

## 2. Frontend

```bash
cd frontend
cp .env.example .env
# Remplis :
#   VITE_PIMLICO_API_KEY   (dashboard Pimlico)
#   VITE_FACTORY_ADDRESS   (sortie du déploiement)
#   VITE_COUNTER_ADDRESS   (sortie du déploiement)
#   VITE_ENTRY_POINT       (0x0000000071727De22E5E9d8BAf0edAc6f37da032)
#   VITE_RPC_URL           (Alchemy Sepolia)
```

```bash
npm install --legacy-peer-deps
npm run dev
# → http://localhost:5173
```

### Onglets

| Onglet | Fonction |
|---|---|
| **Owner Flow** | Signer et envoyer une UserOp (increment Counter) via MetaMask |
| **Session Key Flow** | Générer une clé temporaire, l'enregistrer, puis l'utiliser sans MetaMask |
| **Indexer** | Live feed des UserOperationEvent indexés sur Mainnet |

### Démo pas à pas

1. Connecter MetaMask (réseau Sepolia)
2. **Owner Flow** → cliquer "Incrémenter" → signer dans MetaMask → compteur +1
3. **Session Key Flow** → Étape 1 "Générer" → Étape 2 "Enregistrer" (signe avec MetaMask) → Étape 3 "Incrémenter" (aucune popup MetaMask)
4. **Indexer** → observer le live feed des UserOps Mainnet

---

## 3. Indexer (Backend)

```bash
cd indexer
cp .env.example .env
# Remplis :
#   RPC_URL       (Alchemy **Mainnet**, pas Sepolia)
#   START_BLOCK   (ex: 24886900 — ajuste proche de la tête actuelle)
#   PORT          (3001 par défaut)
```

```bash
npm install
npm run dev
```

Le backfill démarre automatiquement puis passe en mode live (poll toutes les 12s).

### API

| Endpoint | Description |
|---|---|
| `GET /health` | Sanity check |
| `GET /events?limit=50` | Dernières UserOps indexées (triées par block desc) |
| `GET /stats` | `{total, successRate, sponsoredRate}` |

### Vérification

```bash
curl http://localhost:3001/stats
curl "http://localhost:3001/events?limit=3"
```

---

## Adresses déployées (Sepolia)

| Contrat | Adresse |
|---|---|
| Counter | `0x316D02c92F5Ee696559E8d272C54BBD33C282640` |
| SmartAccountFactory | `0x3430cc199813086Efd7443a22DF969Cb5fBDe4DE` |
| SmartAccount | `0x90498b377B7a22B0B18327faF68A000C983Fa20D` |

---

## Stack technique

| Couche | Technologie | Justification |
|---|---|---|
| Smart Contracts | Solidity + Foundry | Tests en Solidity, compilation rapide, outillage CLI |
| Frontend | React + TypeScript + Vite | Écosystème standard, viem/wagmi natifs TypeScript |
| Blockchain | viem + wagmi + permissionless.js | Typed, tree-shakable, support ERC-4337 natif |
| Bundler | Pimlico | Leader ERC-4337, supporte EntryPoint v0.7 |
| Indexer | Node.js + TypeScript + tsx | Cohérent avec le frontend, réutilisation de viem |
| Base de données | SQLite (better-sqlite3) | Zéro setup, suffisant pour démo |
| API | Express + CORS | Simple, stateless, debug via curl |
| Node provider | Alchemy | Fiabilité, latence, tier gratuit suffisant |

---

## Crédits

Odyce Anassan, aidé par Claude IA pour comprendre et faire correctement chaque point
