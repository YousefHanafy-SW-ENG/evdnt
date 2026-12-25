import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { databaseId, openDatabase, type AiProvider } from '@evdnt/core';
import { DATABASE_HEADER, startServer } from './server';

const FIRST_PORT = 4000;
const PORTS_TO_TRY = 50;

export interface DashboardOptions {
  /** The database to show. Undefined for the default file. */
  databaseUrl?: string;
  databaseAuthToken?: string;
  password?: string;
  webFolder: string;
  /** See `ServerOptions`. */
  ai?: AiProvider;
  lock?: () => Promise<() => void>;
  port?: number;
  openBrowser?: (url: string) => void;
  /** Resolves when the dashboard should stop. */
  untilStopped?: () => Promise<void>;
}

/** Shows the dashboard in the browser until Ctrl+C, or opens the one that already runs. */
export async function runDashboard(options: DashboardOptions): Promise<void> {
  const { password, webFolder, ai, lock, port: firstPort = FIRST_PORT } = options;
  const { openBrowser = openInBrowser, untilStopped = untilInterrupted } = options;
  const db = await openDatabase({ url: options.databaseUrl, authToken: options.databaseAuthToken });
  try {
    const id = databaseId(options.databaseUrl);
    for (let port = firstPort; port < firstPort + PORTS_TO_TRY; port++) {
      const url = `http://localhost:${port}`;
      const state = await checkPort(port, id);
      if (state === 'other') continue;
      if (state === 'same') {
        console.log(`The dashboard is already open at ${url}`);
        openBrowser(url);
        return;
      }
      const onError = (message: string) => console.error(`! ${message}`);
      const server = await startServer({ db, password, webFolder, ai, lock, databaseId: id, port, onError }).catch(
        (error: NodeJS.ErrnoException) => {
          // Taken since the check.
          if (error.code === 'EADDRINUSE') return undefined;
          throw error;
        },
      );
      if (!server) continue;
      try {
        console.log(`Dashboard: ${url} (Ctrl+C to stop)`);
        openBrowser(url);
        await untilStopped();
      } finally {
        await server.app.close();
      }
      console.log('\nDashboard stopped.');
      return;
    }
  } finally {
    db.$client.close();
  }
  throw new Error(`Ports ${firstPort} to ${firstPort + PORTS_TO_TRY - 1} are all in use. Close a program and try again.`);
}

/** The address of a dashboard that shows this database on this laptop now, if there is one. */
export async function findOpenDashboard(databaseUrl: string | undefined): Promise<string | undefined> {
  const id = databaseId(databaseUrl);
  for (let port = FIRST_PORT; port < FIRST_PORT + PORTS_TO_TRY; port++) {
    if ((await checkPort(port, id)) === 'same') return `http://localhost:${port}`;
  }
  return undefined;
}

/** Whether a port is free, shows this database already, or belongs to something else. */
async function checkPort(port: number, id: string): Promise<'free' | 'same' | 'other'> {
  // `localhost` can mean both, and a program on ::1 would get the browser instead of evdnt.
  const [v4, v6] = await Promise.all([isTaken('127.0.0.1', port), isTaken('::1', port)]);
  if (!v4 && !v6) return 'free';
  if (!v4 || v6) return 'other';
  try {
    const signal = AbortSignal.timeout(2000);
    const reply = await fetch(`http://127.0.0.1:${port}/api/status`, { signal, redirect: 'manual' });
    await reply.body?.cancel();
    return reply.headers.get(DATABASE_HEADER) === id ? 'same' : 'other';
  } catch {
    return 'other';
  }
}

function isTaken(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const finish = (taken: boolean) => {
      socket.destroy();
      resolve(taken);
    };
    socket.setTimeout(1000, () => finish(true));
    socket.once('connect', () => finish(true));
    socket.once('error', () => finish(false));
  });
}

export function openInBrowser(url: string): void {
  const [command, args] =
    process.platform === 'darwin'
      ? (['open', [url]] as const)
      : process.platform === 'win32'
        ? (['rundll32', ['url.dll,FileProtocolHandler', url]] as const)
        : (['xdg-open', [url]] as const);
  // Without a browser, the printed address is enough.
  spawn(command, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}

export function untilInterrupted(): Promise<void> {
  return new Promise((resolve) => {
    const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
    const stop = () => {
      for (const signal of signals) process.off(signal, stop);
      resolve();
    };
    for (const signal of signals) process.on(signal, stop);
  });
}
