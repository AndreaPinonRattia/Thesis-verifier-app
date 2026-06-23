import * as SQLite from 'expo-sqlite';
import { sha256 } from '@noble/hashes/sha256';

let db: SQLite.SQLiteDatabase | null = null;

export async function initDB(): Promise<void> {
  db = await SQLite.openDatabaseAsync('verifier.db');
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS verified_tokens (
      token_hash  TEXT    PRIMARY KEY,
      verified_at INTEGER NOT NULL
    );
  `);
}

// Derives a hex-encoded SHA-256 digest from the raw JWS payload string.
function computeTokenHash(payload: string): string {
  const bytes = sha256(new TextEncoder().encode(payload));
  return Array.from(bytes as Uint8Array)
    .map((b: number) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hasTokenBeenUsed(payload: string): Promise<boolean> {
  if (!db) throw new Error('Database not initialised');
  const hash = computeTokenHash(payload);
  const row = await db.getFirstAsync<{ token_hash: string }>(
    'SELECT token_hash FROM verified_tokens WHERE token_hash = ?',
    hash
  );
  return row !== null;
}

export async function markTokenAsUsed(payload: string): Promise<void> {
  if (!db) throw new Error('Database not initialised');
  const hash = computeTokenHash(payload);
  const now = Math.floor(Date.now() / 1000);
  await db.runAsync(
    'INSERT INTO verified_tokens (token_hash, verified_at) VALUES (?, ?)',
    hash,
    now
  );
}
