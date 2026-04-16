// ─────────────────────────────────────────────────────────────────────────────
// abi.ts — ABI des 3 events ERC-4337 émis par l'EntryPoint v0.7
//
// On n'a besoin QUE des events pour un indexer — pas des fonctions.
// viem utilise cet ABI pour décoder automatiquement les logs on-chain.
// ─────────────────────────────────────────────────────────────────────────────

export const ENTRY_POINT_EVENTS = [
  {
    // Émis à chaque UserOp exécutée (succès OU échec)
    type: 'event',
    name: 'UserOperationEvent',
    inputs: [
      { indexed: true,  name: 'userOpHash',     type: 'bytes32' },
      { indexed: true,  name: 'sender',         type: 'address' },
      { indexed: true,  name: 'paymaster',      type: 'address' },
      { indexed: false, name: 'nonce',          type: 'uint256' },
      { indexed: false, name: 'success',        type: 'bool'    },
      { indexed: false, name: 'actualGasCost',  type: 'uint256' },
      { indexed: false, name: 'actualGasUsed',  type: 'uint256' },
    ],
  },
  {
    // Émis uniquement quand un nouveau SmartAccount est déployé via initCode
    type: 'event',
    name: 'AccountDeployed',
    inputs: [
      { indexed: true,  name: 'userOpHash', type: 'bytes32' },
      { indexed: true,  name: 'sender',    type: 'address' },
      { indexed: false, name: 'factory',   type: 'address' },
      { indexed: false, name: 'paymaster', type: 'address' },
    ],
  },
  {
    // Émis quand l'execution phase échoue (mais la UserOp est déjà "finalisée" côté bundler)
    type: 'event',
    name: 'UserOperationRevertReason',
    inputs: [
      { indexed: true,  name: 'userOpHash',   type: 'bytes32' },
      { indexed: true,  name: 'sender',       type: 'address' },
      { indexed: false, name: 'nonce',        type: 'uint256' },
      { indexed: false, name: 'revertReason', type: 'bytes'   },
    ],
  },
] as const
