// ─────────────────────────────────────────────────────────────────────────────
// server.ts — API REST minimale
//
// Endpoints :
//   GET /events?limit=50  → derniers UserOperationEvent (triés block desc)
//   GET /stats            → total, success rate, % sponsored
//   GET /health           → sanity check (utile pour monitoring)
//
// CORS activé en wildcard — en production on restreindrait au domaine du front.
// ─────────────────────────────────────────────────────────────────────────────
import express from 'express'
import cors from 'cors'
import { getRecentUserOps, getStats } from './db.js'
import 'dotenv/config'

const PORT = Number(process.env.PORT ?? 3001)

export function startServer() {
  const app = express()
  app.use(cors())

  app.get('/health', (_req, res) => {
    res.json({ ok: true })
  })

  app.get('/events', (req, res) => {
    const limit = Math.min(Number(req.query.limit ?? 50), 200)
    const rows  = getRecentUserOps(limit)
    res.json(rows)
  })

  app.get('/stats', (_req, res) => {
    res.json(getStats())
  })

  app.listen(PORT, () => {
    console.log(`[server] écoute sur http://localhost:${PORT}`)
  })
}
