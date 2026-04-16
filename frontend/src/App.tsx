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
import { SessionKeyFlow } from './SessionKeyFlow'
import { IndexerFeed } from './IndexerFeed'

function App() {
  const [tab, setTab] = useState<'owner' | 'session' | 'indexer'>('owner')
  const { address, isConnected } = useAccount()
  const { connect, isPending: isConnecting } = useConnect()
  const { disconnect } = useDisconnect()

  const { data: smartAccountAddress } = useReadContract({
    address:      FACTORY_ADDRESS,
    abi:          FACTORY_ABI,
    functionName: 'getAddress',
    args:         [address!, ACCOUNT_SALT],
    chainId:      sepolia.id,
    query:        { enabled: isConnected && !!address },
  })

  return (
    <div>
      <h1>ERC-4337 Smart Account Demo</h1>

      {!isConnected ? (
        <button className="btn btn-primary" onClick={() => connect({ connector: injected() })} disabled={isConnecting}>
          {isConnecting ? 'Connexion...' : 'Connecter MetaMask'}
        </button>
      ) : (
        <>
          <div className="wallet-info">
            <div style={{ marginBottom: 12 }}>
              <div className="label">EOA (MetaMask)</div>
              <div className="address">{address}</div>
            </div>
            <div>
              <div className="label">Smart Account</div>
              <div className="address">{smartAccountAddress ?? 'Calcul en cours...'}</div>
            </div>
          </div>

          <button className="btn" onClick={() => disconnect()}>Déconnecter</button>
        </>
      )}

      {isConnected && smartAccountAddress && (
        <>
          <hr className="divider" />

          <div className="tabs">
            <button className={`tab ${tab === 'owner' ? 'active' : ''}`} onClick={() => setTab('owner')}>
              Owner Flow
            </button>
            <button className={`tab ${tab === 'session' ? 'active' : ''}`} onClick={() => setTab('session')}>
              Session Key Flow
            </button>
            <button className={`tab ${tab === 'indexer' ? 'active' : ''}`} onClick={() => setTab('indexer')}>
              Indexer
            </button>
          </div>

          {tab === 'owner' ? (
            <OwnerFlow ownerAddress={address!} smartAccountAddress={smartAccountAddress} />
          ) : tab === 'session' ? (
            <SessionKeyFlow smartAccountAddress={smartAccountAddress} />
          ) : (
            <IndexerFeed />
          )}
        </>
      )}
    </div>
  )
}

export default App
