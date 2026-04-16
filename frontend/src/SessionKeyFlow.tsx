// ─────────────────────────────────────────────────────────────────────────────
// SessionKeyFlow.tsx
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react'
import { useReadContract, useSwitchChain } from 'wagmi'
import { getWalletClient } from '@wagmi/core'
import { wagmiConfig } from './main'
import { createPublicClient, encodeFunctionData, http } from 'viem'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import { getUserOperationHash, entryPoint07Abi } from 'viem/account-abstraction'
import { createPimlicoClient } from 'permissionless/clients/pimlico'
import { sepolia } from 'wagmi/chains'
import {
  COUNTER_ADDRESS, COUNTER_ABI,
  SMART_ACCOUNT_ABI,
  ENTRY_POINT, PIMLICO_URL, RPC_URL,
} from './config'

const INCREMENT_SELECTOR = '0xd09de08a' as `0x${string}`
const DUMMY_SIGNATURE = `0x${'ec'.repeat(65)}` as `0x${string}`

interface Props {
  smartAccountAddress: `0x${string}`
}

function statusClass(s: string) {
  if (s.startsWith('✅')) return 'status success'
  if (s.startsWith('❌')) return 'status error'
  return 'status loading'
}

function truncate(addr: string) {
  return `${addr.slice(0, 6)}...${addr.slice(-4)}`
}

export function SessionKeyFlow({ smartAccountAddress }: Props) {
  const [status, setStatus]       = useState('')
  const [isLoading, setLoading]   = useState(false)
  const [sessionKey, setSessionKey] = useState<{
    address: `0x${string}`; privateKey: `0x${string}`
  } | null>(null)

  const { switchChainAsync } = useSwitchChain()

  const { data: count, refetch: refetchCount } = useReadContract({
    address: COUNTER_ADDRESS, abi: COUNTER_ABI,
    functionName: 'getCount', args: [smartAccountAddress], chainId: sepolia.id,
  })

  // ── Helpers ─────────────────────────────────────────────────────────────────

  function buildClients() {
    const publicClient = createPublicClient({ chain: sepolia, transport: http(RPC_URL) })
    const pimlicoClient = createPimlicoClient({
      transport: http(PIMLICO_URL), chain: sepolia,
      entryPoint: { address: ENTRY_POINT, version: '0.7' },
    })
    return { publicClient, pimlicoClient }
  }

  async function getNonce(publicClient: ReturnType<typeof createPublicClient>) {
    return publicClient.readContract({
      address: ENTRY_POINT, abi: entryPoint07Abi,
      functionName: 'getNonce', args: [smartAccountAddress, BigInt(0)],
    })
  }

  async function sendRawUserOp(userOpToSend: Record<string, unknown>) {
    const res = await fetch(PIMLICO_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_sendUserOperation', params: [userOpToSend, ENTRY_POINT] }),
    })
    const result = await res.json()
    if (result.error) throw new Error(result.error.message ?? JSON.stringify(result.error))
    return result.result as `0x${string}`
  }

  async function waitForReceipt(opHash: `0x${string}`) {
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 3000))
      const res = await fetch(PIMLICO_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getUserOperationReceipt', params: [opHash] }),
      })
      const result = await res.json()
      if (result.result) return result.result
    }
    return null
  }

  // ── Étape 1 ─────────────────────────────────────────────────────────────────
  function handleGenerateSessionKey() {
    const privateKey = generatePrivateKey()
    const account    = privateKeyToAccount(privateKey)
    setSessionKey({ address: account.address, privateKey })
    setStatus(`✅ Session key générée : ${account.address}`)
  }

  // ── Étape 2 ─────────────────────────────────────────────────────────────────
  async function handleRegisterSessionKey() {
    if (!sessionKey) { setStatus('❌ Génère d\'abord une session key'); return }
    setLoading(true); setStatus('')

    try {
      await switchChainAsync({ chainId: sepolia.id })
      const wc = await getWalletClient(wagmiConfig, { chainId: sepolia.id })
      if (!wc) { setStatus('❌ Wallet non connecté'); return }

      const { publicClient, pimlicoClient } = buildClients()

      setStatus('Récupération du nonce...')
      const nonce = await getNonce(publicClient)

      const expiry = BigInt(Math.floor(Date.now() / 1000) + 3600)

      const innerData = encodeFunctionData({
        abi: SMART_ACCOUNT_ABI, functionName: 'addSessionKey',
        args: [sessionKey.address, expiry, [INCREMENT_SELECTOR]],
      })
      const callData = encodeFunctionData({
        abi: SMART_ACCOUNT_ABI, functionName: 'execute',
        args: [smartAccountAddress, BigInt(0), innerData],
      })

      const gasPrice = await pimlicoClient.getUserOperationGasPrice()
      const userOp = {
        sender: smartAccountAddress, nonce, callData,
        verificationGasLimit: BigInt(200000), callGasLimit: BigInt(100000),
        preVerificationGas: BigInt(100000),
        maxFeePerGas: gasPrice.fast.maxFeePerGas,
        maxPriorityFeePerGas: gasPrice.fast.maxPriorityFeePerGas,
        signature: DUMMY_SIGNATURE,
      }

      const userOpHash = getUserOperationHash({
        userOperation: userOp, entryPointAddress: ENTRY_POINT,
        entryPointVersion: '0.7', chainId: sepolia.id,
      })

      setStatus('En attente de la signature MetaMask (owner)...')
      const signature = await wc.signMessage({ message: { raw: userOpHash } })

      setStatus('Enregistrement de la session key...')
      const userOpToSend: Record<string, unknown> = {
        sender: userOp.sender, nonce: `0x${userOp.nonce.toString(16)}`,
        callData: userOp.callData,
        callGasLimit: `0x${userOp.callGasLimit.toString(16)}`,
        verificationGasLimit: `0x${userOp.verificationGasLimit.toString(16)}`,
        preVerificationGas: `0x${userOp.preVerificationGas.toString(16)}`,
        maxFeePerGas: `0x${userOp.maxFeePerGas.toString(16)}`,
        maxPriorityFeePerGas: `0x${userOp.maxPriorityFeePerGas.toString(16)}`,
        signature,
      }

      const opHash = await sendRawUserOp(userOpToSend)
      setStatus(`UserOp envoyée (${opHash.slice(0, 10)}...) — attente confirmation...`)

      const receipt = await waitForReceipt(opHash)
      if (receipt?.success) {
        setStatus(`✅ Session key enregistrée ! Expire à ${new Date(Number(expiry) * 1000).toLocaleTimeString()}`)
      } else {
        setStatus('❌ Échec de l\'enregistrement')
      }
    } catch (err: any) {
      setStatus(`❌ Erreur : ${err.shortMessage ?? err.message ?? String(err)}`)
    } finally { setLoading(false) }
  }

  // ── Étape 3 ─────────────────────────────────────────────────────────────────
  async function handleSessionKeyIncrement() {
    if (!sessionKey) { setStatus('❌ Génère et enregistre d\'abord une session key'); return }
    setLoading(true); setStatus('')

    try {
      const { publicClient, pimlicoClient } = buildClients()

      setStatus('Récupération du nonce...')
      const nonce = await getNonce(publicClient)

      const innerData = encodeFunctionData({ abi: COUNTER_ABI, functionName: 'increment' })
      const callData = encodeFunctionData({
        abi: SMART_ACCOUNT_ABI, functionName: 'execute',
        args: [COUNTER_ADDRESS, BigInt(0), innerData],
      })

      const gasPrice = await pimlicoClient.getUserOperationGasPrice()
      const userOp = {
        sender: smartAccountAddress, nonce, callData,
        verificationGasLimit: BigInt(200000), callGasLimit: BigInt(100000),
        preVerificationGas: BigInt(100000),
        maxFeePerGas: gasPrice.fast.maxFeePerGas,
        maxPriorityFeePerGas: gasPrice.fast.maxPriorityFeePerGas,
        signature: DUMMY_SIGNATURE,
      }

      const userOpHash = getUserOperationHash({
        userOperation: userOp, entryPointAddress: ENTRY_POINT,
        entryPointVersion: '0.7', chainId: sepolia.id,
      })

      setStatus('Signature avec la session key (pas MetaMask)...')
      const sessionAccount = privateKeyToAccount(sessionKey.privateKey)
      const signature = await sessionAccount.signMessage({ message: { raw: userOpHash } })

      setStatus('Envoi au bundler...')
      const userOpToSend: Record<string, unknown> = {
        sender: userOp.sender, nonce: `0x${userOp.nonce.toString(16)}`,
        callData: userOp.callData,
        callGasLimit: `0x${userOp.callGasLimit.toString(16)}`,
        verificationGasLimit: `0x${userOp.verificationGasLimit.toString(16)}`,
        preVerificationGas: `0x${userOp.preVerificationGas.toString(16)}`,
        maxFeePerGas: `0x${userOp.maxFeePerGas.toString(16)}`,
        maxPriorityFeePerGas: `0x${userOp.maxPriorityFeePerGas.toString(16)}`,
        signature,
      }

      const opHash = await sendRawUserOp(userOpToSend)
      setStatus(`UserOp envoyée (${opHash.slice(0, 10)}...) — attente confirmation...`)

      const receipt = await waitForReceipt(opHash)
      if (receipt?.success) {
        setStatus('✅ Compteur incrémenté par la session key !')
        await refetchCount()
      } else {
        setStatus('❌ UserOp échouée on-chain')
      }
    } catch (err: any) {
      setStatus(`❌ Erreur : ${err.shortMessage ?? err.message ?? String(err)}`)
    } finally { setLoading(false) }
  }

  // ── Rendu ───────────────────────────────────────────────────────────────────
  return (
    <div>
      <h2>Session Key Flow</h2>

      <div className="counter-display">
        Compteur : {count !== undefined ? count.toString() : '...'}
      </div>

      <div className="step">
        <h3>Etape 1 — Générer une session key</h3>
        <button className="btn" onClick={handleGenerateSessionKey} disabled={isLoading}>
          Générer une session key
        </button>
        {sessionKey && (
          <p style={{ marginTop: 8 }}>
            <span className="addr" data-full={sessionKey.address}>
              {truncate(sessionKey.address)}
            </span>
          </p>
        )}
      </div>

      <div className="step">
        <h3>Etape 2 — Enregistrer sur le SmartAccount</h3>
        <p className="step-hint">
          Autorise cette clé à appeler increment() pendant 1 heure. Signature owner requise.
        </p>
        <button className="btn" onClick={handleRegisterSessionKey} disabled={isLoading || !sessionKey}>
          Enregistrer la session key
        </button>
      </div>

      <div className="step">
        <h3>Etape 3 — Incrémenter avec la session key</h3>
        <p className="step-hint">
          Aucune popup MetaMask — la session key signe directement en JS.
        </p>
        <button className="btn btn-primary" onClick={handleSessionKeyIncrement} disabled={isLoading || !sessionKey}>
          Incrémenter (session key)
        </button>
      </div>

      {status && <div className={statusClass(status)}>{status}</div>}
    </div>
  )
}
