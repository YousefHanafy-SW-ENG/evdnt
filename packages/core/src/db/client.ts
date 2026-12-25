import { createHash } from 'node:crypto';
import { mkdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client/sqlite3';
import { drizzle } from 'drizzle-orm/libsql/sqlite3';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { evdntHome } from '../home';
import * as schema from './schema';

// The builds of core and cli copy this folder next to their output, so the same relative
// path works from source, from this repo's dist and from the package installed from npm.
const migrationsFolder = fileURLToPath(new URL('./migrations', import.meta.url));

export const defaultDatabaseFile = () => join(evdntHome(), 'evdnt.db');

/** Tells two databases apart without showing where they are. The file has to exist. */
export const databaseId = (file = defaultDatabaseFile()) =>
  createHash('sha256').update(realpathSync(file)).digest('hex').slice(0, 32);

/** How long to wait for another evdnt that is writing, such as the dashboard during a run. */
const BUSY_TIMEOUT_MS = 5000;

/** Connects without creating or changing any table. */
export function connectDatabase(file = defaultDatabaseFile()) {
  const client = createClient({ url: pathToFileURL(file).href, timeout: BUSY_TIMEOUT_MS });
  return drizzle(client, { schema });
}

/** Opens the database and applies any missing migrations. Close it with `db.$client.close()`. */
export async function openDatabase(file = defaultDatabaseFile()) {
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const db = connectDatabase(file);
  try {
    await migrate(db, { migrationsFolder });
    return db;
  } catch (error) {
    db.$client.close();
    throw error;
  }
}

export type Database = Awaited<ReturnType<typeof openDatabase>>;
