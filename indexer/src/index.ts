// ─────────────────────────────────────────────────────────────────────────────
// index.ts — point d'entrée : démarre l'indexer ET le serveur API en parallèle
// ─────────────────────────────────────────────────────────────────────────────
import { startIndexer } from './indexer.js'
import { startServer } from './server.js'

startServer()
startIndexer().catch(err => {
  console.error('[fatal] indexer crashed:', err)
  process.exit(1)
})
