// ─────────────────────────────────────────────────────────────────────────────
// OwnerFlow.tsx
//
// Ce composant gère les deux actions du owner :
//   1. Déployer le SmartAccount + appeler increment() en une seule UserOp
//   2. Appeler increment() sur un compte déjà déployé
//
// Tout passe par sendUserOp(), qui construit, signe et soumet la UserOperation.
// ─────────────────────────────────────────────────────────────────────────────
import { useState } from 'react'
import { useWalletClient, useReadContract } from 'wagmi'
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

// Signature factice de 65 bytes utilisée uniquement pour l'estimation de gas.
// L'EntryPoint a besoin d'une signature de la bonne taille pour calculer le gas,
// mais elle n'est pas validée à ce stade.
const DUMMY_SIGNATURE = `0x${'ec'.repeat(65)}` as `0x${string}`

interface Props {
  ownerAddress:        `0x${string}`
  smartAccountAddress: `0x${string}`
}

export function OwnerFlow({ ownerAddress, smartAccountAddress }: Props) {
  const [status, setStatus]     = useState('')
  const [isLoading, setLoading] = useState(false)

  // walletClient = le signer MetaMask, fourni par wagmi
  const { data: walletClient } = useWalletClient()

  // Lecture du compteur on-chain — se rafraîchit via refetchCount()
  const { data: count, refetch: refetchCount } = useReadContract({
    address:      COUNTER_ADDRESS,
    abi:          COUNTER_ABI,
    functionName: 'getCount',
    args:         [smartAccountAddress],
    chainId:      sepolia.id,
  })

  // ─────────────────────────────────────────────────────────────────────────
  // sendUserOp — construit et soumet une UserOperation complète
  //
  // @param innerData  calldata de la fonction cible (ex: increment())
  // @param deploy     true = inclure le déploiement du SmartAccount dans la UserOp
  // ─────────────────────────────────────────────────────────────────────────
  async function sendUserOp(innerData: `0x${string}`, deploy: boolean) {
    if (!walletClient) { setStatus('❌ Wallet non connecté'); return }
    setLoading(true)
    setStatus('')

    try {
      // ── Clients ──────────────────────────────────────────────────────────
      // publicClient : lit la blockchain (nonce, bytecode, etc.)
      const publicClient = createPublicClient({
        chain:     sepolia,
        transport: http(RPC_URL),
      })

      // pimlicoClient : bundler Pimlico — estimation gas, envoi UserOp
      const pimlicoClient = createPimlicoClient({
        transport:  http(PIMLICO_URL),
        chain:      sepolia,
        entryPoint: { address: ENTRY_POINT, version: '0.7' },
      })

      // ── Étape 1 : nonce ──────────────────────────────────────────────────
      // L'EntryPoint stocke un nonce par compte pour éviter les replays.
      // getNonce(sender, key=0) → nonce séquentiel classique
      setStatus('Récupération du nonce...')
      const nonce = await publicClient.readContract({
        address:      ENTRY_POINT,
        abi:          entryPoint07Abi,
        functionName: 'getNonce',
        args:         [smartAccountAddress, BigInt(0)],
      })

      // ── Étape 2 : callData ───────────────────────────────────────────────
      // Le callData de la UserOp = appel à SmartAccount.execute(target, value, data)
      // execute() sera appelé par l'EntryPoint après validation
      const callData = encodeFunctionData({
        abi:          SMART_ACCOUNT_ABI,
        functionName: 'execute',
        args:         [COUNTER_ADDRESS, BigInt(0), innerData],
      })

      // ── Étape 3 : factoryData (déploiement uniquement) ───────────────────
      // Si le compte n'existe pas encore, on inclut :
      //   factory     = adresse de la SmartAccountFactory
      //   factoryData = encodage de createAccount(owner, salt)
      // L'EntryPoint appellera factory.createAccount() avant execute()
      const factory     = deploy ? FACTORY_ADDRESS : undefined
      const factoryData = deploy
        ? encodeFunctionData({
            abi:          FACTORY_ABI,
            functionName: 'createAccount',
            args:         [ownerAddress, ACCOUNT_SALT],
          })
        : undefined

      // ── Étape 4 : estimation du gas ──────────────────────────────────────
      // On envoie la UserOp sans gas défini + signature factice.
      // Le bundler simule l'exécution et retourne les limites de gas nécessaires.
      setStatus('Estimation du gas...')
      const gasEstimate = await pimlicoClient.estimateUserOperationGas({
        sender:      smartAccountAddress,
        nonce,
        factory,
        factoryData,
        callData,
        signature:   DUMMY_SIGNATURE,
       })

      // ── Étape 5 : prix du gas ────────────────────────────────────────────
      // Pimlico fournit 3 niveaux (slow/standard/fast).
      // On prend "fast" pour une confirmation rapide en démo.
      const gasPrice = await pimlicoClient.getUserOperationGasPrice()

      // ── UserOp complète (sans signature finale) ──────────────────────────
      const userOp = {
        sender:               smartAccountAddress,
        nonce,
        factory,
        factoryData,
        callData,
        ...gasEstimate,
        maxFeePerGas:         gasPrice.fast.maxFeePerGas,
        maxPriorityFeePerGas: gasPrice.fast.maxPriorityFeePerGas,
        signature:            DUMMY_SIGNATURE,
      }

      // ── Étape 6 : hash de la UserOp ──────────────────────────────────────
      // getUserOperationHash calcule le hash selon la spec ERC-4337 v0.7 :
      // keccak256(abi.encode(keccak256(packUserOp(userOp)), entryPoint, chainId))
      // C'est exactement ce hash que validateUserOp() vérifie côté contrat.
      const userOpHash = getUserOperationHash({
        userOperation:      userOp,
        entryPointAddress:  ENTRY_POINT,
        entryPointVersion:  '0.7',
        chainId:            sepolia.id,
      })

      // ── Étape 7 : signature MetaMask ─────────────────────────────────────
      // signMessage({ raw: hash }) signe le hash avec le préfixe EIP-191.
      // → correspond exactement à toEthSignedMessageHash() dans validateUserOp()
      setStatus('En attente de la signature MetaMask...')
      const signature = await walletClient.signMessage({
        message: { raw: userOpHash },
      })

      // ── Étape 8 : envoi au bundler ───────────────────────────────────────
      // Pimlico reçoit la UserOp, la valide, puis la soumet à l'EntryPoint.
      setStatus('Envoi au bundler Pimlico...')
      const opHash = await pimlicoClient.sendUserOperation({
        ...userOp,
        signature,
      })

      // ── Étape 9 : attente de confirmation ────────────────────────────────
      setStatus(`UserOp envoyée (${opHash.slice(0, 10)}...) — attente confirmation...`)
      const receipt = await pimlicoClient.waitForUserOperationReceipt({ hash: opHash })

      if (receipt.success) {
        setStatus(`✅ Succès ! Tx : ${receipt.receipt.transactionHash.slice(0, 18)}...`)
        await refetchCount() // rafraîchit le compteur affiché
      } else {
        setStatus('❌ UserOp échouée on-chain')
      }

    } catch (err: any) {
      setStatus(`❌ Erreur : ${err.shortMessage ?? err.message ?? String(err)}`)
    } finally {
      setLoading(false)
    }
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  // Premier appel : déploie le compte ET incrémente en une seule UserOp
  async function handleDeployAndIncrement() {
    const data = encodeFunctionData({ abi: COUNTER_ABI, functionName: 'increment' })
    await sendUserOp(data, true)
  }

  // Appels suivants : le compte est déjà déployé
  async function handleIncrement() {
    const data = encodeFunctionData({ abi: COUNTER_ABI, functionName: 'increment' })
    await sendUserOp(data, false)
  }

  // ── Rendu ──────────────────────────────────────────────────────────────────
  return (
    <div>
      <h2>Owner Flow</h2>

      <p>
        <strong>Compteur actuel :</strong>{' '}
        {count !== undefined ? count.toString() : '...'}
      </p>

      <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
        {/* Bouton 1 : à utiliser la première fois (déploiement + action) */}
        <button onClick={handleDeployAndIncrement} disabled={isLoading}>
          {isLoading ? '...' : '🚀 Déployer + Incrémenter'}
        </button>

        {/* Bouton 2 : à utiliser une fois le compte déployé */}
        <button onClick={handleIncrement} disabled={isLoading}>
          {isLoading ? '...' : '➕ Incrémenter'}
        </button>
      </div>

      {/* Bloc de statut — affiche l'étape en cours ou le résultat */}
      {status && (
        <p style={{ padding: 12, background: '#f5f5f5', borderRadius: 4, wordBreak: 'break-all' }}>
          {status}
        </p>
      )}
    </div>
  )
}
