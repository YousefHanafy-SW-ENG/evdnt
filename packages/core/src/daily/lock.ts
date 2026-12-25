import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client/sqlite3';
import { evdntHome } from '../home';

/**
 * Lets one evdnt run at a time on this laptop. The lock is an open write transaction on an empty
 * SQLite file: the system drops it when the process ends in any way, so it can never be left behind.
 */
export async function acquireRunLock(): Promise<() => void> {
  const folder = evdntHome();
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const client = createClient({ url: pathToFileURL(join(folder, 'run.lock')).href });
  try {
    const transaction = await client.transaction('write');
    return () => {
      transaction.close();
      client.close();
    };
  } catch (error) {
    client.close();
    if (!String((error as { code?: string }).code).startsWith('SQLITE_BUSY')) throw error;
    throw new Error('evdnt is already running, or the dashboard is writing a report. Wait for it to finish, then try again.');
  }
}
