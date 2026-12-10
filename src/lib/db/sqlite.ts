import * as fs from "node:fs";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { APP_CONFIG } from "@/lib/config";

interface DbHolder {
  db: DatabaseSync | null;
  dbPath: string | null;
}

const globalForDb = globalThis as unknown as {
  __personapulseSqlite?: DbHolder;
};

function getDataDir(): string {
  return process.env.PERSONAPULSE_DATA_DIR || APP_CONFIG.dataDir;
}

export function getDbPath(): string {
  return path.join(getDataDir(), "personapulse.db");
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS personas (
      id TEXT NOT NULL,
      owner_user_id TEXT NOT NULL,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (owner_user_id, id)
    );

    CREATE TABLE IF NOT EXISTS runs (
      run_id TEXT PRIMARY KEY,
      owner_user_id TEXT,
      suite_id TEXT,
      target_url TEXT NOT NULL,
      goal TEXT NOT NULL,
      mode TEXT NOT NULL,
      max_steps INTEGER NOT NULL,
      status TEXT NOT NULL,
      is_showcase INTEGER NOT NULL DEFAULT 0,
      share_token TEXT UNIQUE,
      target_config_json TEXT,
      summary_json TEXT NOT NULL,
      synthesis_json TEXT,
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_runs_owner_created ON runs(owner_user_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_runs_showcase ON runs(is_showcase);

    CREATE TABLE IF NOT EXISTS debrief_messages (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES runs(run_id) ON DELETE CASCADE,
      persona_id TEXT NOT NULL,
      question TEXT NOT NULL,
      answer TEXT NOT NULL,
      speech_style TEXT NOT NULL,
      audio_asset_path TEXT,
      source TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_debrief_run_persona ON debrief_messages(run_id, persona_id, created_at ASC);

    CREATE TABLE IF NOT EXISTS suites (
      id TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      name TEXT NOT NULL,
      target_url TEXT NOT NULL,
      goal TEXT NOT NULL,
      mode TEXT NOT NULL,
      device_mode TEXT NOT NULL,
      max_steps INTEGER NOT NULL,
      persona_ids_json TEXT NOT NULL,
      target_config_json TEXT,
      last_run_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_suites_owner ON suites(owner_user_id, updated_at DESC);
  `);
}

/**
 * Returns the singleton SQLite DatabaseSync connection for the active dataDir.
 * Automatically recreates the connection if `PERSONAPULSE_DATA_DIR` changes in tests.
 */
export function getDb(): DatabaseSync {
  const dbPath = getDbPath();
  if (!globalForDb.__personapulseSqlite) {
    globalForDb.__personapulseSqlite = { db: null, dbPath: null };
  }
  const holder = globalForDb.__personapulseSqlite;
  if (holder.db && holder.dbPath === dbPath) {
    return holder.db;
  }

  if (holder.db) {
    try {
      holder.db.close();
    } catch {
      // Ignore close error on path switch.
    }
    holder.db = null;
  }

  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  initSchema(db);
  holder.db = db;
  holder.dbPath = dbPath;
  return db;
}

export function closeDb(): void {
  const holder = globalForDb.__personapulseSqlite;
  if (holder?.db) {
    try {
      holder.db.close();
    } catch {
      // Ignore close errors.
    }
    holder.db = null;
    holder.dbPath = null;
  }
}
