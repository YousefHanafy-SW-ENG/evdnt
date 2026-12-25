import {
  connectDatabase,
  isTimeZone,
  metaKeys,
  NewerDatabaseError,
  openDatabase,
  reasonOf,
  getMeta,
  setMeta,
  toPageUrl,
  type Database,
} from '@evdnt/core';
import { untilInterrupted } from './dashboard';
import { startServer } from './server';

const DEFAULT_PORT = 10_000;

type Env = NodeJS.ProcessEnv;

/** The address of the page: set by hand, or given by the hosting service. */
export function findAddress(env: Env): string | undefined {
  const custom = env.EVDNT_ADDRESS?.trim();
  if (custom) {
    const url = toPageUrl(custom);
    if (!url) throw new Error('EVDNT_ADDRESS is not a web address. Use one such as https://log.example.com');
    return url;
  }
  const given =
    (env.RENDER === 'true' && env.RENDER_EXTERNAL_HOSTNAME) ||
    env.RAILWAY_PUBLIC_DOMAIN ||
    (env.FLY_APP_NAME && `${env.FLY_APP_NAME}.fly.dev`);
  return given ? toPageUrl(given) : undefined;
}

/** The dashboard on a server, for `evdnt online`. All settings are environment variables. */
export async function runOnline({ webFolder, env = process.env }: { webFolder: string; env?: Env }) {
  const missing = ['DATABASE_URL', 'EVDNT_PASSWORD'].filter((name) => !env[name]?.trim());
  if (missing.length > 0) throw new Error(`Set ${missing.join(' and ')} first. .env.example explains each setting.`);
  const url = env.DATABASE_URL!.trim();
  const authToken = env.DATABASE_AUTH_TOKEN?.trim();
  const address = findAddress(env);

  let db: Database;
  try {
    db = await openDatabase({ url, authToken });
  } catch (error) {
    if (!(error instanceof NewerDatabaseError)) throw new Error(`The database cannot be opened: ${reasonOf(error)}`);
    // Starts anyway, so that the page can say that it has to be updated.
    db = connectDatabase({ url, authToken });
  }
  try {
    if (!env.TZ?.trim()) {
      const timeZone = await getMeta(db, metaKeys.timeZone);
      if (timeZone && isTimeZone(timeZone)) process.env.TZ = timeZone;
    }
    const port = Number(env.PORT?.trim() || DEFAULT_PORT);
    const onError = (message: string) => console.error(`! ${message}`);
    const password = env.EVDNT_PASSWORD!.trim();
    const server = await startServer({ db, host: '0.0.0.0', port, password, address, webFolder, onError });
    try {
      // `evdnt online` on a laptop sees here that this page uses the same database.
      if (address) await setMeta(db, metaKeys.pageUrl, address);
      console.log(`evdnt is running on port ${server.port} for ${address}`);
      await untilInterrupted();
    } finally {
      await server.app.close();
    }
  } finally {
    db.$client.close();
  }
}
