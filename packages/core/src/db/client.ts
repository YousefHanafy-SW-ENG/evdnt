import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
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

/** Tells two databases apart without showing where they are. The file has to exist. */
export function databaseId(url = process.env.DATABASE_URL): string {
  const file = databaseFile(url);
  const place = file === undefined ? url!.replace(/[?#].*$/, '') : realpathSync(resolve(file));
  return createHash('sha256').update(place).digest('hex').slice(0, 32);
}

/** How long to wait for another evdnt that is writing, such as the dashboard during a run. */
const BUSY_TIMEOUT_MS = 5000;
/** For one answer of an online database. */
const ONLINE_TIMEOUT_MS = 30_000;

const fetchInTime = (request: Request) => fetch(request, { signal: AbortSignal.timeout(ONLINE_TIMEOUT_MS) });

/** Connects without creating or changing any table. */
export function connectDatabase(options: DatabaseOptions = {}) {
  const url = options.url || process.env.DATABASE_URL;
  const isOwnPath = !url || /^(?:file:)?~\//.test(url);
  const client = createClient({
    url: isOwnPath ? pathToFileURL(databaseFile(url)!).href : url,
    // A token from the environment is not for a database that was passed in.
    authToken: options.authToken || (options.url ? undefined : process.env.DATABASE_AUTH_TOKEN) || undefined,
    timeout: BUSY_TIMEOUT_MS,
    ...(databaseFile(url) === undefined && { fetch: fetchInTime }),
  });
  return drizzle(client, { schema });
}

/** A newer evdnt has changed the tables, so this one could misread or damage them. */
export class NewerDatabaseError extends Error {
  constructor() {
    super('This log was saved by a newer evdnt. Update evdnt on this laptop, then try again.');
  }
}

const newestMigration = () => {
  const journal = readFileSync(join(migrationsFolder, 'meta/_journal.json'), 'utf8');
  return Math.max(...(JSON.parse(journal) as { entries: { when: number }[] }).entries.map((e) => e.when));
};

/** Whether the database has migrations that this evdnt does not know. */
export async function isDatabaseNewer(db: ReturnType<typeof connectDatabase>): Promise<boolean> {
  try {
    const { rows } = await db.$client.execute('select max(created_at) from __drizzle_migrations');
    return Number(rows[0]?.[0] ?? 0) > newestMigration();
  } catch (error) {
    if (/no such table/i.test(String((error as Error).message))) return false;
    throw error;
  }
}

/** Opens the database and applies any missing migrations. Close it with `db.$client.close()`. */
export async function openDatabase(options: DatabaseOptions = {}) {
  const url = options.url || process.env.DATABASE_URL;
  if (!url || /^(?:file:)?~\//.test(url)) {
    mkdirSync(dirname(databaseFile(url)!), { recursive: true, mode: 0o700 });
  }
  const db = connectDatabase(options);
  try {
    if (await isDatabaseNewer(db)) throw new NewerDatabaseError();
    await migrate(db, { migrationsFolder });
    return db;
  } catch (error) {
    db.$client.close();
    throw error;
  }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>;
