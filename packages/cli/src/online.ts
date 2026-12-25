import { randomInt } from 'node:crypto';
import { existsSync, rmSync } from 'node:fs';
import {
  acquireRunLock,
  checkCopy,
  checkPage,
  connectDatabase,
  copyLog,
  countLog,
  databaseFile,
  getMeta,
  inspectDatabase,
  localTimeZone,
  metaKeys,
  NewerDatabaseError,
  onlineProblem,
  openDatabase,
  readConfig,
  setMeta,
  shortenHome,
  toPageUrl,
  updateConfig,
  type Config,
} from '@evdnt/core';
import { findOpenDashboard, openInBrowser } from '@evdnt/server';
import { clipboard, type Clipboard } from './clipboard';
import { guide, Stopped, type Guide } from './guide';
import { fail, plural } from './text';

const TURSO = 'https://app.turso.tech';
const RENDER = 'https://dashboard.render.com';
/** A first deploy is done when the user goes on, but a free server can be asleep again. */
const PAGE_WAIT_MS = 180_000;

export interface OnlineTools {
  ui: Guide;
  clipboard: Clipboard;
  openBrowser: (url: string) => void;
  /** An open dashboard could still change the old log. */
  findDashboard: typeof findOpenDashboard;
  pageWaitMs: number;
}

const realTools: OnlineTools = {
  ui: guide,
  clipboard,
  openBrowser: openInBrowser,
  findDashboard: findOpenDashboard,
  pageWaitMs: PAGE_WAIT_MS,
};

interface Target {
  url: string;
  token: string;
}

/** `evdnt online`: one step at a time. config.json remembers the step, so it can be stopped anywhere. */
export async function onlineCommand(tools: Partial<OnlineTools> = {}): Promise<void> {
  const all = { ...realTools, ...tools };
  try {
    if (process.env.DATABASE_URL?.trim() || process.env.DATABASE_AUTH_TOKEN?.trim()) {
      throw new Error('DATABASE_URL or DATABASE_AUTH_TOKEN is set in your terminal. Unset them first, because evdnt online saves its own.');
    }
    await setUp(all);
  } catch (error) {
    if (error instanceof Stopped) {
      console.error('\nStopped. What is done is saved. To go on, run: evdnt online');
      process.exitCode = 130;
      return;
    }
    fail(error);
  }
}

async function setUp(tools: OnlineTools): Promise<void> {
  const { ui } = tools;
  let config = await readConfig();
  const isOnline = databaseFile(config.databaseUrl) === undefined;
  ui.start(config.online || isOnline ? 'evdnt online: going on where you stopped' : 'evdnt online: open your log anywhere');

  if (isOnline && !config.online) {
    ui.say(config.dashboardUrl ? `Your log is online already, at ${config.dashboardUrl}` : 'Your log is in the online database already.');
    if (config.dashboardUrl && !(await ui.confirm('Set up the page again, with a new password?', false))) {
      return ui.end('Nothing changed. To test everything, run: evdnt doctor');
    }
  }
  if (!isOnline) {
    ui.say('Three steps: an online database (Turso), your own page (Render), and the address of the page. Both have a free plan.\nYou can stop with Ctrl+C and go on later.');
    await moveLog(tools, config);
    config = await readConfig();
  }
  if (config.online?.step === 'cleanup') {
    await offerCleanup(ui, config.online.oldFile);
    await updateConfig({ online: { step: 'page' } });
    config = await readConfig();
  }
  await setUpPage(tools, config);
}

/** Step 1: a tested database with the log in it. */
async function moveLog(tools: OnlineTools, config: Config): Promise<void> {
  const { ui } = tools;
  ui.step('Step 1 of 3: the online database');
  const saved = config.online?.databaseUrl
    ? { url: config.online.databaseUrl, token: config.online.databaseAuthToken ?? '' }
    : undefined;
  const target = saved && (await ui.confirm('Use the database you entered last time?', true)) ? saved : await askDatabase(tools);
  const content = await tryDatabase(ui, target);

  if (content === 'other') {
    throw new Error('This database has tables of another program, so evdnt did not touch it. Create a new, empty one in Turso, then run: evdnt online');
  }
  const file = databaseFile(config.databaseUrl)!;
  const isOwnCopy = saved?.url === target.url && existsSync(file);
  if (content === 'partial' && !isOwnCopy) {
    throw new Error('This database has a copy that was never finished. Go on where it was started, or create a new, empty database in Turso.');
  }
  await updateConfig({ online: { step: 'copy', databaseUrl: target.url, databaseAuthToken: target.token } });

  const release = await acquireRunLock();
  try {
    if (existsSync(file)) {
      const open = await tools.findDashboard(config.databaseUrl);
      if (open) throw new Error(`The dashboard is open at ${open}. Press Ctrl+C in its terminal, then run: evdnt online`);
    }
    const online = await openDatabase({ url: target.url, authToken: target.token });
    try {
      const joins = await bringLog(ui, config.databaseUrl, file, online, content === 'log');
      await setMeta(online, metaKeys.timeZone, localTimeZone());
      // From here on, evdnt saves online.
      await updateConfig({
        databaseUrl: target.url,
        databaseAuthToken: target.token,
        dashboardUrl: undefined,
        online: joins || !existsSync(file) ? { step: 'page' } : { step: 'cleanup', oldFile: file },
      });
    } finally {
      online.$client.close();
    }
  } finally {
    release();
  }
}

async function askDatabase({ ui, openBrowser }: OnlineTools): Promise<Target> {
  ui.say(
    [
      `Opening ${TURSO}`,
      '1. Sign up or log in.',
      '2. Create a database called evdnt. Choose the location closest to Frankfurt, because your page will run there.',
      '3. Copy its URL, and create a token that can read and write and does not expire.',
      'What you paste here stays hidden, and is only saved in config.json on this laptop.',
    ].join('\n'),
  );
  openBrowser(TURSO);
  const url = await ui.secret('Database URL (starts with libsql://)', (value) =>
    toDatabaseUrl(value) ? undefined : 'That is not a database URL. Copy the one that starts with libsql://',
  );
  const token = await ui.secret('Database token', (value) =>
    /^\S+$/.test(value.trim()) ? undefined : 'Paste the whole token, without spaces.',
  );
  return { url: toDatabaseUrl(url)!, token };
}

export function toDatabaseUrl(text: string): string | undefined {
  const url = URL.parse(text.trim());
  if (!url || url.username || url.password || url.search || url.hash) return undefined;
  const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
  // Without encryption, anyone on the way could read the token.
  if (!['libsql:', 'https:'].includes(url.protocol) && !(isLocal && url.protocol === 'http:')) return undefined;
  return url.hostname ? text.trim().replace(/\/+$/, '') : undefined;
}

/** Connects and looks, but changes nothing yet. */
async function tryDatabase(ui: Guide, { url, token }: Target) {
  const db = connectDatabase({ url, authToken: token });
  try {
    return await ui.during('Testing the database', () => inspectDatabase(db));
  } catch (error) {
    const problem = onlineProblem(error);
    if (problem === 'token') throw new Error('Turso refused the token. Create a new one for this database, then run: evdnt online');
    if (problem === 'other') throw new Error('The database gave an unexpected answer. Check the URL, then run: evdnt online');
    throw new Error('The database does not answer. Check the URL and your internet connection, then run: evdnt online');
  } finally {
    db.$client.close();
  }
}

type Online = Awaited<ReturnType<typeof openDatabase>>;

/** Copies the local log, or joins the one that is online. Returns whether it joined another log. */
async function bringLog(
  ui: Guide,
  localUrl: string | undefined,
  file: string,
  online: Online,
  isLogOnline: boolean,
): Promise<boolean> {
  if (!existsSync(file)) {
    ui.say(isLogOnline ? 'Found your log in this database. This laptop now uses it too.' : 'The database is ready.');
    return isLogOnline;
  }
  const local = await openDatabase({ url: localUrl });
  try {
    const { days, entries } = await countLog(local);
    if (isLogOnline) {
      // The same log, for example when evdnt was stopped right after the copy.
      if ((await ui.during('Comparing with the log on this laptop', () => checkCopy(local, online))) !== undefined) {
        ui.say('This log is already online, and every row is the same.');
        return false;
      }
      if (days > 0) {
        ui.warn(
          `The database has an evdnt log already, and this laptop has another one with ${plural(days, 'project day')}. They cannot be mixed.\nIf you join, this laptop uses the online log. Its own log stays in ${shortenHome(file)}, but you no longer see it.`,
        );
        if (!(await ui.confirm('Join the online log?', false))) throw new Stopped();
      }
      ui.say('Joined the online log.');
      return true;
    }
    const text = `Copying your log (${plural(days, 'project day')}, ${entries} ${entries === 1 ? 'entry' : 'entries'})`;
    const rows = await ui.during(text, async (show) => {
      await copyLog(local, online, (count) => show(`${text}: ${plural(count, 'row')}`));
      show('Checking that every row arrived unchanged');
      return checkCopy(local, online);
    });
    if (rows === undefined) {
      throw new Error('The copy is not the same as your log, so evdnt keeps using this laptop. Nothing is lost. Run evdnt online again.');
    }
    ui.say(`All ${plural(rows, 'row')} arrived unchanged.`);
    return false;
  } catch (error) {
    if (error instanceof NewerDatabaseError || error instanceof Stopped) throw error;
    if (onlineProblem(error) === 'offline') {
      throw new Error('The connection was lost while copying. Your log on this laptop is unchanged. Run evdnt online again.', { cause: error });
    }
    throw error;
  } finally {
    local.$client.close();
  }
}

/** The log is online and checked. The file here is only a copy that gets old. */
async function offerCleanup(ui: Guide, file: string | undefined): Promise<void> {
  if (!file) return;
  const files = [file, `${file}-wal`, `${file}-shm`, `${file}-journal`].filter((path) => existsSync(path));
  if (files.length === 0) return;
  const names = files.map(shortenHome).join(', ');
  if (await ui.confirm(`Your log is online now. Delete the old copy on this laptop? (${names})`, false)) {
    for (const path of files) rmSync(path);
    ui.say('Deleted.');
  } else {
    ui.say('Kept. evdnt does not use it any more, so you can delete it later.');
  }
}

/** Steps 2 and 3: the page, and its address. */
async function setUpPage(tools: OnlineTools, config: Config): Promise<void> {
  const { ui } = tools;
  const target = { url: config.databaseUrl!, token: config.databaseAuthToken ?? '' };
  const db = connectDatabase({ url: target.url, authToken: target.token });
  try {
    const known = await getMeta(db, metaKeys.pageUrl);
    if (config.dashboardUrl) {
      await changePassword(tools, target);
    } else if (known && (await ui.confirm(`Use your page at ${known}?`, true))) {
      return await finish(tools, db, known);
    } else if (known || !(await ui.confirm('Is your page on Render running already?', false))) {
      await deploy(tools, target);
    }

    ui.step('Step 3 of 3: the address of your page');
    const initial = config.dashboardUrl ?? (await getMeta(db, metaKeys.pageUrl));
    const answer = await ui.ask('Address of your page', {
      example: 'https://evdnt-abcd.onrender.com',
      initial,
      check: (value) => (toPageUrl(value) ? undefined : 'Copy the address that starts with https:// from the top of the service in Render.'),
    });
    await finish(tools, db, toPageUrl(answer)!);
  } catch (error) {
    if (onlineProblem(error) === 'offline') {
      throw new Error('The online database does not answer. Check your internet connection, then run: evdnt online', { cause: error });
    }
    throw error;
  } finally {
    db.$client.close();
  }
}

/** Tests the page, then saves its address. */
async function finish({ ui, pageWaitMs }: OnlineTools, db: ReturnType<typeof connectDatabase>, url: string) {
  const page = await ui.during('Testing the page. A sleeping page needs about a minute', () => checkPage(url, { waitMs: pageWaitMs }));
  if (page.status !== 'ok') throw new Error(`${page.text} ${page.fix} Then run: evdnt online`);
  if ((await getMeta(db, metaKeys.pageUrl)) !== url) {
    throw new Error(`${url} works, but it uses another database. Check DATABASE_URL under Environment in Render, then run: evdnt online`);
  }
  await updateConfig({ dashboardUrl: url, online: undefined });
  ui.say('The page works, and it asks visitors for the password.');
  ui.end(`Done. From now on, evdnt saves online and opens ${url}`);
}

async function deploy(tools: OnlineTools, { url, token }: Target): Promise<void> {
  const { ui, openBrowser } = tools;
  ui.step('Step 2 of 3: your own page');
  const password = await showPassword(ui);
  ui.say(
    [
      `Opening ${RENDER}/blueprints`,
      '1. Sign up or log in with GitHub.',
      '2. Choose New Blueprint Instance, and connect your evdnt repository.',
      '3. Render reads render.yaml from it and asks for three values. evdnt copies them for you, one by one.',
    ].join('\n'),
  );
  openBrowser(`${RENDER}/blueprints`);
  await ui.enter('Go on when Render asks for the values');
  await handOver(tools, [
    ['DATABASE_URL', url],
    ['DATABASE_AUTH_TOKEN', token],
    ['EVDNT_PASSWORD', password],
  ]);
  await ui.enter('Choose Deploy Blueprint in Render. Go on when the service says Live, after a few minutes');
}

async function changePassword(tools: OnlineTools, { url, token }: Target): Promise<void> {
  const { ui, openBrowser } = tools;
  ui.step('Step 2 of 3: a new password for your page');
  const password = await showPassword(ui);
  ui.say(`Opening ${RENDER}\nChoose the evdnt service, then Environment, then Edit.`);
  openBrowser(RENDER);
  await ui.enter('Go on when you see the values');
  await handOver(tools, [
    ['DATABASE_URL', url],
    ['DATABASE_AUTH_TOKEN', token],
    ['EVDNT_PASSWORD', password],
  ]);
  await ui.enter('Save in Render. Go on when the service says Live again');
}

/** The only time the password is shown. It is saved nowhere on this laptop. */
async function showPassword(ui: Guide): Promise<string> {
  const password = createPassword();
  ui.say(`The password of your page:\n\n  ${password}\n\nSave it in your password manager now. evdnt shows it only once and does not keep it.`);
  await ui.enter('Go on when you have saved it');
  return password;
}

/** Without letters that look alike. 24 of these cannot be guessed. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';

export function createPassword(): string {
  const group = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');
  return [group(), group(), group(), group()].join('-');
}

/** Gives the values to paste through the clipboard, so that no token is ever printed. */
async function handOver({ ui, clipboard }: OnlineTools, values: [name: string, value: string][]): Promise<void> {
  try {
    for (const [name, value] of values) {
      if (await clipboard.copy(value)) {
        await ui.enter(`${name} is on your clipboard. Paste it in Render, then go on here`);
      } else {
        const where = name === 'EVDNT_PASSWORD' ? 'your password manager' : `${name === 'DATABASE_URL' ? 'databaseUrl' : 'databaseAuthToken'} in ~/.evdnt/config.json`;
        await ui.enter(`evdnt cannot use the clipboard here. Copy ${name} from ${where}, then go on here`);
      }
    }
  } finally {
    // Not for the next program that reads the clipboard.
    const left = (await clipboard.read())?.trim();
    if (left && values.some(([, value]) => value === left)) await clipboard.copy('');
  }
}
