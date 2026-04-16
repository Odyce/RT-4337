// ─────────────────────────────────────────────────────────────────────────────
// OwnerFlow.tsx
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react'
import { useReadContract, useSwitchChain } from 'wagmi'
import { getWalletClient } from '@wagmi/core'
import { wagmiConfig } from './main'
import { createPublicClient, encodeFunctionData, http } from 'viem'
import { getUserOperationHash, entryPoint07Abi } from 'viem/account-abstraction'
import { createPimlicoClient } from 'permissionless/clients/pimlico'
import { sepolia } from 'wagmi/chains'
import {
  FACTORY_ADDRESS, FACTORY_ABI,
  COUNTER_ADDRESS, COUNTER_ABI,
  SMART_ACCOUNT_ABI,
  ENTRY_POINT, PIMLICO_URL, RPC_URL,
  ACCOUNT_SALT
} from './config'

const DUMMY_SIGNATURE = `0x${'ec'.repeat(65)}` as `0x${string}`

interface Props {
  ownerAddress:        `0x${string}`
  smartAccountAddress: `0x${string}`
}

// Déduit la classe CSS du status à partir de son contenu
function statusClass(s: string) {
  if (s.startsWith('✅')) return 'status success'
  if (s.startsWith('❌')) return 'status error'
  return 'status loading'
}

export function OwnerFlow({ ownerAddress, smartAccountAddress }: Props) {
  const [status, setStatus]     = useState('')
  const [isLoading, setLoading] = useState(false)

  const { switchChainAsync } = useSwitchChain()

  const { data: count, refetch: refetchCount } = useReadContract({
    address:      COUNTER_ADDRESS,
    abi:          COUNTER_ABI,
    functionName: 'getCount',
    args:         [smartAccountAddress],
    chainId:      sepolia.id,
  })

  async function sendUserOp(innerData: `0x${string}`, deploy: boolean) {
    setLoading(true)
    setStatus('')

    try {
      await switchChainAsync({ chainId: sepolia.id })
      const wc = await getWalletClient(wagmiConfig, { chainId: sepolia.id })
      if (!wc) { setStatus('❌ Wallet non connecté'); return }

      const publicClient = createPublicClient({
        chain: sepolia, transport: http(RPC_URL),
      })
      const pimlicoClient = createPimlicoClient({
        transport: http(PIMLICO_URL), chain: sepolia,
        entryPoint: { address: ENTRY_POINT, version: '0.7' },
      })

      setStatus('Récupération du nonce...')
      const nonce = await publicClient.readContract({
        address: ENTRY_POINT, abi: entryPoint07Abi,
        functionName: 'getNonce', args: [smartAccountAddress, BigInt(0)],
      })

      const callData = encodeFunctionData({
        abi: SMART_ACCOUNT_ABI, functionName: 'execute',
        args: [COUNTER_ADDRESS, BigInt(0), innerData],
      })

      const factory     = deploy ? FACTORY_ADDRESS : undefined
      const factoryData = deploy
        ? encodeFunctionData({ abi: FACTORY_ABI, functionName: 'createAccount', args: [ownerAddress, ACCOUNT_SALT] })
        : undefined

      setStatus('Préparation du gas...')
      const gasEstimate = {
        verificationGasLimit: deploy ? BigInt(1000000) : BigInt(200000),
        callGasLimit:         BigInt(200000),
        preVerificationGas:   BigInt(200000),
      }
      const gasPrice = await pimlicoClient.getUserOperationGasPrice()

      const userOp = {
        sender: smartAccountAddress, nonce, factory, factoryData, callData,
        ...gasEstimate,
        maxFeePerGas:         gasPrice.fast.maxFeePerGas,
        maxPriorityFeePerGas: gasPrice.fast.maxPriorityFeePerGas,
        signature:            DUMMY_SIGNATURE,
      }

      const userOpHash = getUserOperationHash({
        userOperation: userOp, entryPointAddress: ENTRY_POINT,
        entryPointVersion: '0.7', chainId: sepolia.id,
      })

      setStatus('En attente de la signature MetaMask...')
      const signature = await wc.signMessage({ message: { raw: userOpHash } })

      setStatus('Envoi au bundler Pimlico...')
      const userOpToSend: Record<string, unknown> = {
        sender:               userOp.sender,
        nonce:                `0x${userOp.nonce.toString(16)}`,
        callData:             userOp.callData,
        callGasLimit:         `0x${userOp.callGasLimit.toString(16)}`,
        verificationGasLimit: `0x${userOp.verificationGasLimit.toString(16)}`,
        preVerificationGas:   `0x${userOp.preVerificationGas.toString(16)}`,
        maxFeePerGas:         `0x${userOp.maxFeePerGas.toString(16)}`,
        maxPriorityFeePerGas: `0x${userOp.maxPriorityFeePerGas.toString(16)}`,
        signature,
      }
      if (deploy && userOp.factory && userOp.factoryData) {
        userOpToSend.factory     = userOp.factory
        userOpToSend.factoryData = userOp.factoryData
      }

      const rpcResponse = await fetch(PIMLICO_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_sendUserOperation', params: [userOpToSend, ENTRY_POINT] }),
      })
      const rpcResult = await rpcResponse.json()
      if (rpcResult.error) throw new Error(rpcResult.error.message ?? JSON.stringify(rpcResult.error))
      const opHash = rpcResult.result as `0x${string}`

      setStatus(`UserOp envoyée (${opHash.slice(0, 10)}...) — attente confirmation...`)
      let receipt = null
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 3000))
        const pollResponse = await fetch(PIMLICO_URL, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getUserOperationReceipt', params: [opHash] }),
        })
        const pollResult = await pollResponse.json()
        if (pollResult.result) { receipt = pollResult.result; break }
      }

      if (receipt?.success) {
        setStatus(`✅ Succès ! Tx : ${receipt.receipt.transactionHash.slice(0, 18)}...`)
        await refetchCount()
      } else if (receipt) {
        setStatus('❌ UserOp échouée on-chain')
      } else {
        setStatus('❌ Timeout — vérifie sur Sepolia Etherscan')
      }

    } catch (err: any) {
      setStatus(`❌ Erreur : ${err.shortMessage ?? err.message ?? String(err)}`)
    } finally {
      setLoading(false)
    }
  }

  async function handleDeployAndIncrement() {
    const data = encodeFunctionData({ abi: COUNTER_ABI, functionName: 'increment' })
    await sendUserOp(data, true)
  }

  async function handleIncrement() {
    const data = encodeFunctionData({ abi: COUNTER_ABI, functionName: 'increment' })
    await sendUserOp(data, false)
  }

  return (
    <div>
      <h2>Owner Flow</h2>

      <div className="counter-display">
        Compteur : {count !== undefined ? count.toString() : '...'}
      </div>

      <div className="btn-row">
        <button className="btn" onClick={handleDeployAndIncrement} disabled={isLoading}>
          {isLoading ? '...' : 'Déployer + Incrémenter'}
        </button>
        <button className="btn btn-primary" onClick={handleIncrement} disabled={isLoading}>
          {isLoading ? '...' : 'Incrémenter'}
        </button>
      </div>

      {status && <div className={statusClass(status)}>{status}</div>}
    </div>
  )
}
