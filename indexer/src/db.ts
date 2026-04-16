// ─────────────────────────────────────────────────────────────────────────────
// db.ts — persistance SQLite
//
// On crée 3 tables : user_ops, account_deployments, revert_reasons.
// Plus une table "state" qui stocke le dernier block indexé (pour reprendre).
//
// Clé primaire = userOpHash (unique globalement) → INSERT OR IGNORE évite
// les doublons si on re-scanne la même plage de blocs.
// ─────────────────────────────────────────────────────────────────────────────
import Database from 'better-sqlite3'

const db = new Database('data.db')
db.pragma('journal_mode = WAL') // meilleures perfs en écriture

// ── Schéma ──────────────────────────────────────────────────────────────────
db.exec(`
  CREATE TABLE IF NOT EXISTS user_ops (
    userOpHash      TEXT PRIMARY KEY,
    sender          TEXT NOT NULL,
    paymaster       TEXT NOT NULL,
    nonce           TEXT NOT NULL,
    success         INTEGER NOT NULL,
    actualGasCost   TEXT NOT NULL,
    actualGasUsed   TEXT NOT NULL,
    blockNumber     INTEGER NOT NULL,
    blockTimestamp  INTEGER NOT NULL,
    txHash          TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_user_ops_block  ON user_ops(blockNumber DESC);
  CREATE INDEX IF NOT EXISTS idx_user_ops_sender ON user_ops(sender);

  CREATE TABLE IF NOT EXISTS account_deployments (
    userOpHash TEXT PRIMARY KEY,
    sender     TEXT NOT NULL,
    factory    TEXT NOT NULL,
    paymaster  TEXT NOT NULL,
    blockNumber INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS revert_reasons (
    userOpHash   TEXT PRIMARY KEY,
    sender       TEXT NOT NULL,
    nonce        TEXT NOT NULL,
    revertReason TEXT NOT NULL,
    blockNumber  INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS state (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
`)

// ── Requêtes préparées (plus rapides que des strings à chaque appel) ────────
const insertUserOp = db.prepare(`
  INSERT OR IGNORE INTO user_ops
    (userOpHash, sender, paymaster, nonce, success, actualGasCost, actualGasUsed, blockNumber, blockTimestamp, txHash)
  VALUES
    (@userOpHash, @sender, @paymaster, @nonce, @success, @actualGasCost, @actualGasUsed, @blockNumber, @blockTimestamp, @txHash)
`)

const insertDeployment = db.prepare(`
  INSERT OR IGNORE INTO account_deployments
    (userOpHash, sender, factory, paymaster, blockNumber)
  VALUES
    (@userOpHash, @sender, @factory, @paymaster, @blockNumber)
`)

const insertRevert = db.prepare(`
  INSERT OR IGNORE INTO revert_reasons
    (userOpHash, sender, nonce, revertReason, blockNumber)
  VALUES
    (@userOpHash, @sender, @nonce, @revertReason, @blockNumber)
`)

const upsertState = db.prepare(`
  INSERT INTO state (key, value) VALUES (?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value
`)

const readState = db.prepare(`SELECT value FROM state WHERE key = ?`)

// ── API publique ────────────────────────────────────────────────────────────
export type UserOpRow = {
  userOpHash: string; sender: string; paymaster: string; nonce: string
  success: 0 | 1; actualGasCost: string; actualGasUsed: string
  blockNumber: number; blockTimestamp: number; txHash: string
}

export function saveUserOp(row: UserOpRow) {
  insertUserOp.run(row)
}

export function saveDeployment(row: {
  userOpHash: string; sender: string; factory: string; paymaster: string; blockNumber: number
}) {
  insertDeployment.run(row)
}

export function saveRevert(row: {
  userOpHash: string; sender: string; nonce: string; revertReason: string; blockNumber: number
}) {
  insertRevert.run(row)
}

export function getLastIndexedBlock(): bigint | null {
  const row = readState.get('last_indexed_block') as { value: string } | undefined
  return row ? BigInt(row.value) : null
}

export function setLastIndexedBlock(block: bigint) {
  upsertState.run('last_indexed_block', block.toString())
}

// ── Requêtes pour l'API REST ────────────────────────────────────────────────
export function getRecentUserOps(limit = 50) {
  return db.prepare(`
    SELECT * FROM user_ops ORDER BY blockNumber DESC, userOpHash DESC LIMIT ?
  `).all(limit)
}

export function getStats() {
  const total     = db.prepare(`SELECT COUNT(*) as c FROM user_ops`).get() as { c: number }
  const success   = db.prepare(`SELECT COUNT(*) as c FROM user_ops WHERE success = 1`).get() as { c: number }
  const sponsored = db.prepare(`
    SELECT COUNT(*) as c FROM user_ops
    WHERE paymaster != '0x0000000000000000000000000000000000000000'
  `).get() as { c: number }

  return {
    total:         total.c,
    successRate:   total.c > 0 ? success.c / total.c : 0,
    sponsoredRate: total.c > 0 ? sponsored.c / total.c : 0,
  }
}

export default db
