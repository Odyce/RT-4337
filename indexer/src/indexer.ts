// ─────────────────────────────────────────────────────────────────────────────
// indexer.ts — cœur de l'indexer
//
// Deux modes de fonctionnement :
//   1. BACKFILL : scanne les blocs passés par chunks (depuis START_BLOCK ou
//      depuis le dernier block indexé en DB si on reprend après un crash).
//   2. LIVE     : poll toutes les 12s les nouveaux blocs et indexe les events.
//
// Protection reorgs : on n'indexe QUE les blocs avec >= CONFIRMATIONS blocs
// derrière eux. Un bloc à la tête de la chaîne peut encore être réorg'd.
// ─────────────────────────────────────────────────────────────────────────────
import { createPublicClient, http, parseAbiItem, type Log } from 'viem'
import { mainnet } from 'viem/chains'
import { ENTRY_POINT_EVENTS } from './abi.js'
import {
  saveUserOp, saveDeployment, saveRevert,
  getLastIndexedBlock, setLastIndexedBlock,
} from './db.js'
import 'dotenv/config'

const RPC_URL       = process.env.RPC_URL!
const ENTRY_POINT   = process.env.ENTRY_POINT as `0x${string}`
const START_BLOCK   = BigInt(process.env.START_BLOCK ?? '21000000')
const CONFIRMATIONS = BigInt(process.env.CONFIRMATIONS ?? '5')

// Taille de chunk pour le backfill
// Alchemy limite à 10 blocs par getLogs sur le tier gratuit
const CHUNK_SIZE = BigInt(10)

const client = createPublicClient({
  chain:     mainnet,
  transport: http(RPC_URL, { batch: false }),
})

console.log('[debug] RPC_URL:', JSON.stringify(RPC_URL))
console.log('[debug] ENTRY_POINT:', JSON.stringify(ENTRY_POINT))

// Test minimal : juste un getBlockNumber
client.getBlockNumber().then(n => console.log('[debug] getBlockNumber OK:', n))
  .catch(e => console.log('[debug] getBlockNumber FAIL:', e.message))


// On extrait les 3 event ABIs pour viem
const userOpEventAbi     = ENTRY_POINT_EVENTS.find(e => e.name === 'UserOperationEvent')!
const accountDeployedAbi = ENTRY_POINT_EVENTS.find(e => e.name === 'AccountDeployed')!
const revertReasonAbi    = ENTRY_POINT_EVENTS.find(e => e.name === 'UserOperationRevertReason')!

// ─────────────────────────────────────────────────────────────────────────────
// processLogs — décode chaque log et l'insère dans la DB
// ─────────────────────────────────────────────────────────────────────────────
async function processLogs(logs: Log[], blockTimestamps: Map<bigint, number>) {
  for (const log of logs) {
    const l = log as any // viem retourne des types stricts, on simplifie ici
    const blockNumber = Number(l.blockNumber)
    const timestamp   = blockTimestamps.get(l.blockNumber) ?? 0

    if (l.eventName === 'UserOperationEvent') {
      saveUserOp({
        userOpHash:     l.args.userOpHash,
        sender:         l.args.sender,
        paymaster:      l.args.paymaster,
        nonce:          l.args.nonce.toString(),
        success:        l.args.success ? 1 : 0,
        actualGasCost:  l.args.actualGasCost.toString(),
        actualGasUsed:  l.args.actualGasUsed.toString(),
        blockNumber,
        blockTimestamp: timestamp,
        txHash:         l.transactionHash,
      })
    } else if (l.eventName === 'AccountDeployed') {
      saveDeployment({
        userOpHash:  l.args.userOpHash,
        sender:      l.args.sender,
        factory:     l.args.factory,
        paymaster:   l.args.paymaster,
        blockNumber,
      })
    } else if (l.eventName === 'UserOperationRevertReason') {
      saveRevert({
        userOpHash:   l.args.userOpHash,
        sender:       l.args.sender,
        nonce:        l.args.nonce.toString(),
        revertReason: l.args.revertReason,
        blockNumber,
      })
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// fetchLogsRange — récupère les 3 types d'events sur une plage de blocs
// ─────────────────────────────────────────────────────────────────────────────
async function fetchLogsRange(fromBlock: bigint, toBlock: bigint) {
  // Un seul getLogs avec events multiples = 1 seul appel RPC
  const logs = await client.getLogs({
    address: ENTRY_POINT,
    event:   userOpEventAbi as any,  // un seul event à la fois
    fromBlock,
    toBlock,
  })

  // Récupère les timestamps des blocs touchés (pour l'affichage frontend)
  const blockNumbers = [...new Set(logs.map(l => l.blockNumber!))]
  const timestamps   = new Map<bigint, number>()
  await Promise.all(blockNumbers.map(async bn => {
    const block = await client.getBlock({ blockNumber: bn })
    timestamps.set(bn, Number(block.timestamp))
  }))

  await processLogs(logs, timestamps)
  return logs.length
}

// ─────────────────────────────────────────────────────────────────────────────
// backfill — scanne du dernier block indexé (ou START_BLOCK) jusqu'à la tête
// ─────────────────────────────────────────────────────────────────────────────
async function backfill() {
  const latest     = await client.getBlockNumber()
  const safeHead   = latest - CONFIRMATIONS
  const resumeFrom = getLastIndexedBlock()
  let from         = resumeFrom ? resumeFrom + BigInt(1) : START_BLOCK

  console.log(`[backfill] de ${from} à ${safeHead} (head=${latest}, conf=${CONFIRMATIONS})`)

  while (from <= safeHead) {
    const to = from + CHUNK_SIZE - BigInt(1) > safeHead ? safeHead : from + CHUNK_SIZE - BigInt(1)
    try {
      const count = await fetchLogsRange(from, to)
      setLastIndexedBlock(to)
      if (count > 0) console.log(`[backfill] ${from}–${to} → ${count} events`)
      from = to + BigInt(1)
      await new Promise(r => setTimeout(r, 200)) // throttle : 5 req/s max
    } catch (err: any) {
      console.error(`[backfill] erreur sur ${from}–${to} :`, err.shortMessage ?? err.message)
      // Rate limit ou erreur RPC → on attend et on retry
      await new Promise(r => setTimeout(r, 2000))
    }
  }
  console.log('[backfill] terminé')
}

// ─────────────────────────────────────────────────────────────────────────────
// livePoll — poll toutes les 12s (≈ block time Ethereum) pour les nouveaux blocs
// ─────────────────────────────────────────────────────────────────────────────
async function livePoll() {
  while (true) {
    try {
      const latest   = await client.getBlockNumber()
      const safeHead = latest - CONFIRMATIONS
      const last     = getLastIndexedBlock() ?? START_BLOCK

      if (safeHead > last) {
        const count = await fetchLogsRange(last + BigInt(1), safeHead)
        setLastIndexedBlock(safeHead)
        if (count > 0) console.log(`[live] ${last + BigInt(1)}–${safeHead} → ${count} events`)
      }
    } catch (err: any) {
      console.error('[live] erreur :', err.shortMessage ?? err.message)
    }
    await new Promise(r => setTimeout(r, 12000))
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// start — entrée publique : backfill puis live
// ─────────────────────────────────────────────────────────────────────────────
export async function startIndexer() {
  console.log('[indexer] démarrage')
  await backfill()
  livePoll() // pas de await — tourne en arrière-plan
}
