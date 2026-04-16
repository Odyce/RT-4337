// ─────────────────────────────────────────────────────────────────────────────
// IndexerFeed.tsx
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from 'react'

const API_URL = 'http://localhost:3001'
const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

interface UserOp {
  userOpHash: string; sender: string; paymaster: string; nonce: string
  success: 0 | 1; actualGasCost: string; actualGasUsed: string
  blockNumber: number; blockTimestamp: number; txHash: string
}

interface Stats { total: number; successRate: number; sponsoredRate: number }

function truncate(addr: string, chars = 6) {
  return `${addr.slice(0, chars)}...${addr.slice(-4)}`
}

function formatEth(wei: string) {
  const n = Number(wei) / 1e18
  return n < 0.0001 ? n.toExponential(2) : n.toFixed(6)
}

function timeAgo(ts: number) {
  const diff = Math.floor(Date.now() / 1000) - ts
  if (diff < 60)   return `${diff}s`
  if (diff < 3600) return `${Math.floor(diff / 60)}min`
  return `${Math.floor(diff / 3600)}h`
}

export function IndexerFeed() {
  const [events, setEvents] = useState<UserOp[]>([])
  const [stats,  setStats]  = useState<Stats | null>(null)
  const [error,  setError]  = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false

    async function fetchData() {
      try {
        const [evRes, stRes] = await Promise.all([
          fetch(`${API_URL}/events?limit=30`),
          fetch(`${API_URL}/stats`),
        ])
        if (!evRes.ok || !stRes.ok) throw new Error('API error')
        const ev = await evRes.json()
        const st = await stRes.json()
        if (!cancelled) { setEvents(ev); setStats(st); setError(null) }
      } catch (e: any) {
        if (!cancelled) setError(e.message ?? 'Backend injoignable')
      }
    }

    fetchData()
    const id = setInterval(fetchData, 5000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  return (
    <div>
      <h2>EVM Indexer — ERC-4337 Live Feed</h2>

      {stats && (
        <div className="stats-panel">
          <div className="stat-item">Total indexé : <span className="stat-value">{stats.total}</span></div>
          <div className="stat-item">Success rate : <span className="stat-value">{(stats.successRate * 100).toFixed(1)}%</span></div>
          <div className="stat-item">% sponsored : <span className="stat-value">{(stats.sponsoredRate * 100).toFixed(1)}%</span></div>
        </div>
      )}

      {error && (
        <div className="status error">
          {error} — vérifie que l'indexer tourne sur localhost:3001
        </div>
      )}

      {events.length === 0 && !error && <div className="status loading">Chargement...</div>}

      {events.map(ev => (
        <div key={ev.userOpHash} className={`event-card success-${ev.success ? 'true' : 'false'}`}>
          <div className="event-header">
            <a href={`https://etherscan.io/tx/${ev.txHash}`} target="_blank" rel="noreferrer">
              {truncate(ev.userOpHash, 10)}
            </a>
            <span className="event-meta">block {ev.blockNumber} · {timeAgo(ev.blockTimestamp)}</span>
          </div>
          <div className="event-details">
            <span>sender: <span className="addr" data-full={ev.sender}>{truncate(ev.sender)}</span></span>
            <span>
              {ev.paymaster !== ZERO_ADDRESS
                ? <>paymaster: <span className="addr paymaster-badge" data-full={ev.paymaster}>{truncate(ev.paymaster)}</span></>
                : <span className="self-paid">self-paid</span>}
            </span>
            <span>gas: {formatEth(ev.actualGasCost)} ETH</span>
            <span>{ev.success ? '✓' : '✗'}</span>
          </div>
        </div>
      ))}
    </div>
  )
}
