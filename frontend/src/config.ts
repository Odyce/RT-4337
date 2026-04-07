// ─────────────────────────────────────────────────────────────────────────────
// config.ts — point central de toutes les constantes du projet
//
// Toutes les adresses et ABIs sont ici pour ne pas les éparpiller dans les
// composants. Si une adresse change (redéploiement), on ne modifie qu'ici.
// ─────────────────────────────────────────────────────────────────────────────

// ── Adresses des contrats (lues depuis .env) ──────────────────────────────────
export const FACTORY_ADDRESS  = import.meta.env.VITE_FACTORY_ADDRESS  as `0x${string}`
export const COUNTER_ADDRESS  = import.meta.env.VITE_COUNTER_ADDRESS  as `0x${string}`
export const ENTRY_POINT      = import.meta.env.VITE_ENTRY_POINT      as `0x${string}`
export const PIMLICO_API_KEY  = import.meta.env.VITE_PIMLICO_API_KEY  as string
export const RPC_URL          = import.meta.env.VITE_RPC_URL          as string

// URL du bundler Pimlico pour Sepolia
export const PIMLICO_URL = `https://api.pimlico.io/v2/sepolia/rpc?apikey=${PIMLICO_API_KEY}`

// Salt fixe pour cette démo (chaque owner+salt donne un SmartAccount unique)
export const ACCOUNT_SALT = BigInt(0)

// ── ABIs ─────────────────────────────────────────────────────────────────────
// On ne déclare que les fonctions dont on a besoin — pas besoin de l'ABI complet.
// "as const" permet à TypeScript d'inférer les types précis (important pour viem).

export const FACTORY_ABI = [
  {
    name: 'getAddress',
    type: 'function',
    stateMutability: 'view',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'salt',  type: 'uint256' }
    ],
    outputs: [{ name: '', type: 'address' }]
  },
  {
    // Déploie un SmartAccount — utilisé dans le factoryData de la UserOp de déploiement
    name: 'createAccount',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'owner', type: 'address' },
      { name: 'salt',  type: 'uint256' }
    ],
    outputs: [{ name: 'account', type: 'address' }]
  }
] as const


export const COUNTER_ABI = [
  {
    name: 'increment',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [],
    outputs: []
  },
  {
    // Lit le compteur d'un compte (view = gratuit, pas de gas)
    name: 'getCount',
    type: 'function',
    stateMutability: 'view',
    inputs: [{ name: 'account', type: 'address' }],
    outputs: [{ name: '', type: 'uint256' }]
  }
] as const

export const SMART_ACCOUNT_ABI = [
  {
    // Appelé par le owner pour ajouter une session key
    name: 'addSessionKey',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'key',       type: 'address' },
      { name: 'expiry',    type: 'uint256' },
      { name: 'selectors', type: 'bytes4[]' }
    ],
    outputs: []
  },
  {
    // L'EntryPoint appelle cette fonction après validation
    name: 'execute',
    type: 'function',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'target', type: 'address' },
      { name: 'value',  type: 'uint256' },
      { name: 'data',   type: 'bytes' }
    ],
    outputs: []
  }
] as const
