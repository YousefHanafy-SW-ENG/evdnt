import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import * as schema from './schema';

const DEFAULT_URL = 'file:~/.evdnt/evdnt.db';

// The builds of core and cli copy this folder next to their output, so the same relative
// path works from source, from this repo's dist and from the package installed from npm.
const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));

export interface DatabaseOptions {
  /** Defaults to DATABASE_URL, then to ~/.evdnt/evdnt.db. */
  url?: string;
  /** Defaults to DATABASE_AUTH_TOKEN. Only needed for Turso. */
  authToken?: string;
}

/** Expands `~`, which SQLite does not understand, and makes sure that folder exists. */
function resolveUrl(url: string): string {
  const inHome = /^(?:file:)?~\/(.+)$/.exec(url)?.[1];
  if (!inHome) return url;
  const file = join(homedir(), inHome);
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  return pathToFileURL(file).href;
}

/** Opens the database and applies any missing migrations. Close it with `db.$client.close()`. */
export async function openDatabase(options: DatabaseOptions = {}) {
  const client = createClient({
    url: resolveUrl(options.url || process.env.DATABASE_URL || DEFAULT_URL),
    authToken: options.authToken || process.env.DATABASE_AUTH_TOKEN || undefined,
  });
  try {
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder });
    return db;
  } catch (error) {
    client.close();
    throw error;
  }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>;
