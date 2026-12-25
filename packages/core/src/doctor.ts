import { constants } from 'node:fs';
import { access, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { AiProvider } from './ai/index';
import { addDays, captureSessions, ClaudeCodeSource, dayWindow, localDate } from './capture/index';
import { configPath, isConfigExposed, readConfig, type Config } from './config';
import { savedMachineName } from './daily/machine';
import { getMeta, listMeta, metaKeys } from './daily/meta';
import { ProjectLocator } from './daily/projects';
import { connectDatabase, databaseFile, isDatabaseNewer, type Database } from './db/client';
import { projects } from './db/schema';
import { unlistedConfigDir } from './first-run';
import { findUnlistedEmails, unlistedEmailHint, userEmail } from './git/index';
import { git, GitError } from './git/run';
import { expandHome, shellPath, shortenHome } from './home';
import { checkPage } from './online/page';
import { onlineProblem } from './online/problem';
import { redact } from './redact/index';

export interface Check {
  name: string;
  /** Only a `problem` means that something is broken. `skipped` depends on another check. */
  status: 'ok' | 'warning' | 'problem' | 'skipped';
  text: string;
  /** What to do about it, as a full sentence. */
  fix?: string;
}

export interface DoctorOptions {
  provider: AiProvider;
  nodeVersion?: string;
  /** For a database that does not answer. */
  timeoutMs?: number;
  /** A free server sleeps, and needs about a minute to wake up. */
  pageWaitMs?: number;
}

const MIN_NODE = [22, 12] as const;
/** Claude Code deletes sessions after 30 days, so this leaves some time to act. */
const MAX_DAYS_SINCE_RUN = 20;
const RECENT_DAYS = 7;

type Result = Omit<Check, 'name'>;
const ok = (text: string): Result => ({ status: 'ok', text });
const warning = (text: string, fix: string): Result => ({ status: 'warning', text, fix });
const problem = (text: string, fix: string): Result => ({ status: 'problem', text, fix });
const skipped = (text: string): Result => ({ status: 'skipped', text });

/** Checks the whole setup. Changes nothing, and never asks the AI anything. */
export async function runDoctor(options: DoctorOptions): Promise<Check[]> {
  const { provider, nodeVersion = process.versions.node, timeoutMs = 10_000 } = options;
  const checks: Check[] = [];
  const secrets: string[] = [];
  /** One check that fails in an unexpected way must not hide the others. */
  const add = async (name: string, check: () => Promise<Result | Result[]>) => {
    let results: Result | Result[];
    try {
      results = await check();
    } catch (error) {
      results = problem(`could not be checked: ${reason(error, secrets)}`, 'Fix that, then run: evdnt doctor');
    }
    for (const result of [results].flat()) checks.push({ name, ...result });
  };

  await add('Node.js', async () => checkNode(nodeVersion));

  let config: Config | undefined;
  await add('Config', async () => {
    try {
      config = await readConfig();
    } catch (error) {
      const text = (error as Error).message.replace(/\s*\n\s*/g, ' ');
      return problem(text, 'Correct it, then run: evdnt doctor');
    }
    secrets.push(...[
      config.databaseUrl,
      config.databaseAuthToken,
      config.password,
      config.online?.databaseUrl,
      config.online?.databaseAuthToken,
    ].filter((s) => s !== undefined));
    return checkConfig();
  });

  let db: Database | undefined;
  /** Whether the database has evdnt's tables. */
  let isReady = false;
  await add('Database', async () => {
    if (!config) return skipped('not checked, because of the config');
    const opened = await openForReading(config, timeoutMs, secrets);
    db = opened.db;
    isReady = opened.isReady;
    return opened.result;
  });

  if (config?.dashboardUrl || config?.online) {
    const { dashboardUrl } = config;
    await add('Online page', () => checkOnlinePage(dashboardUrl, isReady ? db : undefined, options.pageWaitMs));
  }

  try {
    let folders: string[] = [];
    let repos: string[] = [];
    await add('Sessions', async () => {
      if (!config) return skipped('not checked, because of the config');
      const found = await checkSessions(config);
      folders = found.folders;
      repos = found.repos;
      return found.results;
    });
    await add('AI', () => checkAi(provider));
    await add('Git email', () => checkGit(config?.emails ?? [], repos));

    const table = isReady ? db : undefined;
    const why =
      checks.find((c) => c.name === 'Database')?.status === 'ok'
        ? warning('evdnt has not run yet.', 'Run: evdnt')
        : skipped('not checked, because of the database');
    await add('Unfinished days', async () => {
      if (table) return checkUnfinished(table);
      return why.status === 'warning' ? ok('none') : why;
    });
    await add('Last run', async () => (table ? checkLastRun(table, folders) : why));
  } finally {
    db?.$client.close();
  }
  return checks;
}

function checkNode(version: string): Result {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  const isEnough = major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]);
  if (isEnough) return ok(version);
  const text = `${version} is too old; evdnt needs ${MIN_NODE.join('.')} or newer.`;
  return problem(text, 'Install the current version from https://nodejs.org');
}

async function checkConfig(): Promise<Result> {
  const path = configPath();
  if (await isConfigExposed()) {
    return problem(
      `other users of this computer can read ${shortenHome(path)}.`,
      `Run: chmod 600 ${shellPath(path)}`,
    );
  }
  const exists = await stat(path).then(() => true, () => false);
  const names = ['DATABASE_URL', 'DATABASE_AUTH_TOKEN', 'EVDNT_AI', 'EVDNT_PASSWORD', 'EVDNT_HOME'];
  const set = names.filter((name) => process.env[name]?.trim());
  const file = exists ? shortenHome(path) : 'no config.json, so the defaults are used';
  return ok(set.length > 0 ? `${file} (set in the environment: ${set.join(', ')})` : file);
}

async function openForReading(
  config: Config,
  timeoutMs: number,
  secrets: string[],
): Promise<{ result: Result; db?: Database; isReady: boolean }> {
  const file = databaseFile(config.databaseUrl);
  if (file) {
    const exists = await stat(file).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return false;
        throw error;
      },
    );
    if (!exists) return { result: ok('not created yet; the next run creates it'), isReady: false };
    try {
      await access(file, constants.R_OK | constants.W_OK);
      await access(dirname(file), constants.W_OK);
    } catch {
      const fix = `Run: chmod u+rwX ${shellPath(dirname(file))} ${shellPath(file)}`;
      return { result: problem(`evdnt may not write to ${shortenHome(file)}.`, fix), isReady: false };
    }
  }

  const place = file ? shortenHome(file) : 'the online database';
  let db: Database | undefined;
  try {
    db = connectDatabase({ url: config.databaseUrl, authToken: config.databaseAuthToken });
    const { $client: client } = db;
    const tables = await withTimeout(
      client.execute("select name from sqlite_master where type = 'table' and name in ('meta', 'projects')"),
      timeoutMs,
    );
    if (file) {
      const [row] = (await client.execute('pragma quick_check(1)')).rows;
      if (row?.[0] !== 'ok') throw new Error('SQLITE_CORRUPT');
    }
    const isReady = tables.rows.length === 2;
    if (isReady && (await withTimeout(isDatabaseNewer(db), timeoutMs))) {
      db.$client.close();
      const fix = 'Install the newest evdnt on this laptop.';
      return { result: problem(`${place} was saved by a newer evdnt.`, fix), isReady: false };
    }
    return { db, isReady, result: ok(isReady ? place : `${place} is empty; the next run fills it`) };
  } catch (error) {
    db?.$client.close();
    return { result: databaseProblem(error, file, place, secrets), isReady: false };
  }
}

function databaseProblem(error: unknown, file: string | undefined, place: string, secrets: string[]): Result {
  const { code, message, cause } = error as Error & { code?: string };
  const details = [code, message, (cause as Error | undefined)?.message].join(' ');
  if (file) {
    if (/SQLITE_(BUSY|LOCKED)/.test(details)) {
      return problem(`${place} is in use.`, 'Wait for the other evdnt to finish, then run: evdnt doctor');
    }
    if (/SQLITE_(NOTADB|CORRUPT)|not a database|malformed/i.test(details)) {
      const path = shellPath(file);
      const fix = `Move it away and start a new one: mv ${path} ${shellPath(`${file}.broken`)} && evdnt --days 30`;
      return problem(`${place} is damaged.`, fix);
    }
  } else {
    const where = process.env.DATABASE_URL?.trim() ? 'the environment' : shortenHome(configPath());
    const kind = onlineProblem(error);
    if (kind === 'token') {
      const setting = process.env.DATABASE_AUTH_TOKEN?.trim()
        ? 'DATABASE_AUTH_TOKEN in the environment'
        : `databaseAuthToken in ${shortenHome(configPath())}`;
      return problem(`${place} refused the token.`, `Create a new token and save it as ${setting}.`);
    }
    if (kind === 'url') {
      return problem('the database URL is not valid.', `Correct it in ${where}. It starts with libsql://`);
    }
    if (kind === 'offline') {
      const fix = `Check your internet connection and the database URL in ${where}.`;
      return problem(`${place} does not answer.`, fix);
    }
  }
  return problem(`${place} cannot be opened: ${reason(error, secrets)}`, 'Fix that, then run: evdnt doctor');
}

async function checkOnlinePage(url: string | undefined, db: Database | undefined, waitMs = 90_000): Promise<Result> {
  if (!url) return warning('the online setup is not finished.', 'To go on, run: evdnt online');
  const page = await checkPage(url, { waitMs });
  if (page.status !== 'ok') return problem(page.text, page.fix);
  const seen = db && (await getMeta(db, metaKeys.pageUrl));
  if (db && seen !== url) {
    return problem(
      `${url} does not use the database of this laptop.`,
      'Compare DATABASE_URL in the settings of the page with databaseUrl in config.json.',
    );
  }
  return ok(`${url}, and it asks visitors for the password`);
}

/** One line per folder, and the repos worked in lately. */
async function checkSessions(config: Config) {
  const results: Result[] = [];
  const folders: string[] = [];
  const repos = new Set<string>();
  for (const { tool, label, path } of config.sources) {
    if (tool !== 'claude_code') {
      const fix = `Until then you can remove it from ${shortenHome(configPath())}.`;
      results.push(warning(`${label}: evdnt cannot read ${tool} yet.`, fix));
      continue;
    }
    const root = join(expandHome(path), 'projects');
    try {
      await readdir(root);
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException;
      results.push(
        code === 'ENOENT' || code === 'ENOTDIR'
          ? problem(
              `${label}: no Claude Code sessions in ${path}.`,
              `Use Claude Code once, or add the right folder with: evdnt folder <path> <label>. A folder that is gone can be removed from ${shortenHome(configPath())}.`,
            )
          : problem(`${label}: evdnt may not read ${path} (${code}).`, `Run: chmod -R u+rX ${shellPath(root)}`),
      );
      continue;
    }
    const today = localDate(new Date());
    const window = { start: dayWindow(addDays(today, 1 - RECENT_DAYS)).start, end: dayWindow(today).end };
    const source = new ClaudeCodeSource([{ label, path }]);
    folders.push((await source.detect())[0]?.path ?? expandHome(path));
    const capture = await captureSessions([source], window);
    const sessions = capture.projects.flatMap((p) => p.sessions);
    const [unreadable] = capture.unreadable;
    results.push(
      unreadable
        ? problem(
            `${label}: ${capture.unreadable.length} unreadable in ${path}, such as ${unreadable}.`,
            `Run: chmod -R u+rX ${shellPath(root)}`,
          )
        : ok(`${label}: ${path}, ${sessions.length} session${sessions.length === 1 ? '' : 's'} in the last ${RECENT_DAYS} days`),
    );
    const locator = new ProjectLocator();
    for (const session of sessions) {
      const { folder } = await locator.locate(session);
      if (folder) repos.add(folder);
    }
  }
  const extra = await unlistedConfigDir(config.sources);
  if (extra) {
    results.push(
      warning(
        `CLAUDE_CONFIG_DIR is ${shortenHome(extra.path)}, which evdnt does not read.`,
        `Run: evdnt folder ${shellPath(extra.path)} ${extra.label}`,
      ),
    );
  }
  return { results, folders, repos: [...repos] };
}

async function checkAi(provider: AiProvider): Promise<Result> {
  const { status, fix = 'Run: evdnt doctor' } = await provider.check();
  if (status === 'ready') return ok(`${provider.name}, installed and signed in`);
  if (status === 'not_installed') {
    return problem(`${provider.name} is not installed, so evdnt saves stats only.`, fix);
  }
  if (status === 'not_signed_in') return problem(`${provider.name} is not signed in.`, fix);
  return warning(`${provider.name} is installed, but does not say whether it is signed in.`, fix);
}

async function checkGit(emails: string[], repos: string[]): Promise<Result[]> {
  try {
    await git(homedir(), ['--version']);
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    const how = process.platform === 'darwin' ? 'Run: xcode-select --install' : 'Install it from https://git-scm.com';
    return [problem('git does not work, so evdnt cannot read commits.', how)];
  }
  const own = await userEmail(homedir());
  const without: string[] = [];
  for (const repo of repos) if (!(await userEmail(repo))) without.push(repo);

  const results: Result[] = [];
  if (emails.length === 0 && !own && (repos.length === 0 || without.length > 0)) {
    const text = 'git does not know your email, so evdnt cannot tell which commits are yours.';
    results.push(problem(text, 'Run: git config --global user.email you@example.com (with your own email)'));
  } else {
    const parts = [own || 'set per repo', emails.length > 0 ? `${emails.length} more in config.json` : ''];
    results.push(ok(parts.filter(Boolean).join(', ')));
  }

  const today = localDate(new Date());
  const window = { start: dayWindow(addDays(today, 1 - RECENT_DAYS)).start, end: dayWindow(today).end };
  const unlisted = new Set<string>();
  for (const repo of repos) {
    for (const email of await findUnlistedEmails(repo, window, emails)) unlisted.add(email);
  }
  for (const email of unlisted) {
    const [text, fix] = unlistedEmailHint(email);
    results.push(warning(text, fix));
  }
  return results;
}

async function checkUnfinished(db: Database): Promise<Result> {
  const hidden = await db.select({ id: projects.id }).from(projects).where(eq(projects.hidden, true));
  const hiddenIds = new Set(hidden.map((p) => p.id));
  const days = [...(await listMeta(db, 'unfinished:'))]
    .map(([key, why]) => ({ date: key.split(':')[1]!, projectId: key.split(':')[2]!, why }))
    .filter((d) => !hiddenIds.has(d.projectId))
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = days.at(-1);
  if (!last) return ok('none');
  const dates = [...new Set(days.map((d) => d.date))];
  const shown = dates.length > 3 ? `${dates[0]} to ${dates.at(-1)}` : dates.join(', ');
  const count = `${days.length} project day${days.length === 1 ? '' : 's'}`;
  return warning(`${count} without a summary (${shown}). Reason: ${last.why}`, 'To try again, run: evdnt');
}

async function checkLastRun(db: Database, folders: string[]): Promise<Result> {
  const machine = await savedMachineName();
  const runs: Date[] = [];
  for (const folder of folders) {
    const value = machine && (await getMeta(db, metaKeys.lastRun(machine, folder)));
    if (!value) {
      return warning(`evdnt has not finished a run for ${shortenHome(folder)} yet.`, 'Run: evdnt');
    }
    runs.push(new Date(value));
  }
  const oldest = runs.sort((a, b) => a.getTime() - b.getTime())[0];
  if (!oldest) return skipped('not checked, because there is no session folder');
  const days = Math.floor((Date.now() - oldest.getTime()) / (24 * 3600_000));
  const when = `${localDate(oldest)} (${days === 0 ? 'less than a day' : days === 1 ? '1 day' : `${days} days`} ago)`;
  if (days <= MAX_DAYS_SINCE_RUN) return ok(when);
  const text = `${when}. Claude Code deletes sessions after 30 days by default.`;
  return warning(text, 'To save them before that, run: evdnt');
}

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('timeout')), ms);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** An error on one line, without the values of secret settings. */
function reason(error: unknown, secrets: string[]): string {
  let text = error instanceof Error ? error.message : String(error);
  for (const secret of secrets) text = text.replaceAll(secret, '[hidden]');
  return redact(text).text.replace(/\s+/g, ' ').trim().slice(0, 300);
}
