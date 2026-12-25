import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { evdntHome, expandHome } from '../home';
import * as schema from './schema';

// The builds of core and cli copy this folder next to their output, so the same relative
// path works from source, from this repo's dist and from the package installed from npm.
const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));

export interface DatabaseOptions {
  /** Defaults to DATABASE_URL, then to evdnt.db in evdnt's folder. */
  url?: string;
  /** Defaults to DATABASE_AUTH_TOKEN. Only needed for Turso. */
  authToken?: string;
}

export const defaultDatabaseFile = () => join(evdntHome(), 'evdnt.db');

/** The file a database URL points to, or undefined if the database is online. */
export function databaseFile(url: string | undefined): string | undefined {
  if (!url) return defaultDatabaseFile();
  // SQLite does not understand `~`.
  if (/^(?:file:)?~\//.test(url)) return expandHome(url.replace(/^file:/, ''));
  if (url.startsWith('file://')) return fileURLToPath(url);
  return url.startsWith('file:') ? url.slice('file:'.length).replace(/\?.*$/, '') : undefined;
}

/** Connects without creating or changing any table. */
export function connectDatabase(options: DatabaseOptions = {}) {
  const url = options.url || process.env.DATABASE_URL;
  const isOwnPath = !url || /^(?:file:)?~\//.test(url);
  const client = createClient({
    url: isOwnPath ? pathToFileURL(databaseFile(url)!).href : url,
    // A token from the environment is not for a database that was passed in.
    authToken: options.authToken || (options.url ? undefined : process.env.DATABASE_AUTH_TOKEN) || undefined,
  });
  return drizzle(client, { schema });
}

/** Opens the database and applies any missing migrations. Close it with `db.$client.close()`. */
export async function openDatabase(options: DatabaseOptions = {}) {
  const url = options.url || process.env.DATABASE_URL;
  if (!url || /^(?:file:)?~\//.test(url)) {
    mkdirSync(dirname(databaseFile(url)!), { recursive: true, mode: 0o700 });
  }
  const db = connectDatabase(options);
  try {
    await migrate(db, { migrationsFolder });
    return db;
  } catch (error) {
    db.$client.close();
    throw error;
  }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>;
