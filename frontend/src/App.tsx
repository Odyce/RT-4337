// ─────────────────────────────────────────────────────────────────────────────
// App.tsx
//
// Hooks wagmi utilisés :
//   useAccount()       → adresse EOA connectée + statut
//   useConnect()       → déclenche la popup MetaMask
//   useDisconnect()    → déconnecte le wallet
//   useReadContract()  → lit factory.getAddress() on-chain (sans gas)
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react'
import { useAccount, useConnect, useDisconnect, useReadContract } from 'wagmi'
import { injected } from 'wagmi/connectors'
import { sepolia } from 'wagmi/chains'
import { FACTORY_ADDRESS, FACTORY_ABI, ACCOUNT_SALT } from './config'
import { OwnerFlow } from './OwnerFlow'

function App() {
  const [tab, setTab] = useState<'owner' | 'session'>('owner')
  const { address, isConnected } = useAccount()
  const { connect, isPending: isConnecting } = useConnect()
  const { disconnect } = useDisconnect()

    // ── Adresse contrefactuelle du SmartAccount ────────────────────────────────
  // useReadContract appelle factory.getAddress(ownerAddress, salt) sur Sepolia.
  // "enabled: isConnected && !!address" : on ne fait la requête que si connecté.
  // Les données sont automatiquement mises en cache et rafraîchies par wagmi.
  const { data: smartAccountAddress } = useReadContract({
    address:      FACTORY_ADDRESS,
    abi:          FACTORY_ABI,
    functionName: 'getAddress',
    args:         [address!, ACCOUNT_SALT],
    chainId:      sepolia.id,
    query:        { enabled: isConnected && !!address },
  })

  return (
    <div style={{ maxWidth: 720, margin: '40px auto', padding: 24, fontFamily: 'monospace' }}>
      <h1 style={{ borderBottom: '2px solid #333', paddingBottom: 12 }}>
        ERC-4337 Smart Account Demo
      </h1>

      {!isConnected ? (
        <button onClick={() => connect({ connector: injected() })} disabled={isConnecting}>
          {isConnecting ? 'Connexion...' : 'Connecter MetaMask'}
        </button>
      ) : (
        <div>
          <p><strong>EOA (MetaMask) :</strong><br />{address}</p>
          <p>
            <strong>Smart Account :</strong><br />
            {smartAccountAddress ?? 'Calcul en cours...'}
          </p>
          <button onClick={() => disconnect()}>Déconnecter</button>
        </div>
      )}

      {/* ── Onglets (visibles uniquement si connecté) ───────────────────── */}
      {isConnected && smartAccountAddress && (
        <>
          <hr style={{ margin: '24px 0' }} />
          <div style={{ display: 'flex', gap: 8, marginBottom: 24 }}>
            <button
              onClick={() => setTab('owner')}
              style={{ fontWeight: tab === 'owner' ? 'bold' : 'normal', padding: '8px 16px' }}
            >
              Owner Flow
            </button>
            <button
              onClick={() => setTab('session')}
              style={{ fontWeight: tab === 'session' ? 'bold' : 'normal', padding: '8px 16px' }}
            >
              Session Key Flow
            </button>
          </div>

          {tab === 'owner' ? (
            <OwnerFlow
              ownerAddress={address!}
              smartAccountAddress={smartAccountAddress}
            />
          ) : (
            <p>[ Session Key Flow — à implémenter ]</p>
          )}
        </>
      )}
    </div>
  )
}

export default App
