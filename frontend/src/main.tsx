// ─────────────────────────────────────────────────────────────────────────────
// main.tsx — point d'entrée de l'application
//
// On enveloppe l'app dans deux providers :
//   - WagmiProvider  : gère la connexion wallet (MetaMask) et les lectures chain
//   - QueryClientProvider : gère le cache des requêtes (requis par wagmi v2)
// ─────────────────────────────────────────────────────────────────────────────
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { WagmiProvider, createConfig, http } from 'wagmi'
import { sepolia } from 'wagmi/chains'
import { injected } from 'wagmi/connectors'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App.tsx'
import { RPC_URL } from './config'
import './index.css'

// Configuration wagmi :
//   - chains    : on travaille uniquement sur Sepolia
//   - connectors: "injected" = MetaMask (ou tout wallet injecté dans le navigateur)
//   - transports: on utilise notre RPC Alchemy pour lire la blockchain
export const wagmiConfig = createConfig({
  chains: [sepolia],
  connectors: [injected()],
  transports: {
    [sepolia.id]: http(RPC_URL)
  }
})

// QueryClient gère le cache et les re-fetches automatiques
const queryClient = new QueryClient()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>
)
