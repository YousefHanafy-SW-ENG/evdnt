import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { connectDatabase, openDatabase, runDaily, setMeta, workItems } from '@evdnt/core';
import { startServer } from '@evdnt/server';
import { createHome, item, mockAi } from '../../core/test/daily-setup';
import { fakeTurso } from '../../core/test/fake-turso';
import { openDashboard } from '../src/dashboard';
import { Stopped, type Guide } from '../src/guide';
import { createPassword, onlineCommand, toDatabaseUrl } from '../src/online';

const { opened } = vi.hoisted(() => ({ opened: [] as string[] }));
vi.mock('@evdnt/server', async (load) => ({
  ...(await load<typeof import('@evdnt/server')>()),
  openInBrowser: (url: string) => opened.push(url),
}));

let home: ReturnType<typeof createHome>;
let turso: Awaited<ReturnType<typeof fakeTurso>>;
let shown: string[];
let errors: string[];
/** Everything put on the clipboard. */
let copied: string[];
let answers: [question: RegExp, answer: string | boolean | (() => unknown)][];
let page: Awaited<ReturnType<typeof startServer>> | undefined;
let closePage = () => {};

/** Takes the answers in order, and fails on a question that was not expected. */
async function answer(question: string): Promise<unknown> {
  shown.push(question);
  const [expected, reply] = answers.shift() ?? [/^$/, ''];
  expect(question).toMatch(expected);
  return typeof reply === 'function' ? reply() : reply;
}
const checked = async (question: string, check?: (value: string) => string | undefined) => {
  const value = String(await answer(question));
  expect(check?.(value)).toBeUndefined();
  return value;
};
const say = (text: string) => void shown.push(text);
const ui: Guide = {
  start: say, step: say, say, warn: say, end: say,
  secret: checked,
  ask: (question, options) => checked(question, options?.check),
  confirm: async (question) => Boolean(await answer(question)),
  enter: async (question) => void (await answer(question)),
  during: async (text, work) => {
    say(text);
    return work(say);
  },
};
const stop = () => {
  throw new Stopped();
};
const online = () =>
  onlineCommand({
    ui, openBrowser: (url) => opened.push(url), pageWaitMs: 0, findDashboard: async () => undefined,
    clipboard: { copy: async (text) => Boolean(copied.push(text)), read: async () => copied.at(-1) },
  });
const config = () => JSON.parse(readFileSync(join(home.home, '.evdnt/config.json'), 'utf8')) as Record<string, unknown>;
const file = () => join(home.home, '.evdnt/evdnt.db');
const titles = async (options: Parameters<typeof openDatabase>[0]) => {
  const db = await openDatabase(options);
  const rows = await db.select().from(workItems);
  db.$client.close();
  return rows.map((row) => row.title);
};
const database = (): typeof answers => [[/Database URL/, turso.url], [/Database token/, turso.token]];
/** Starts the page like Render does, with the password from the clipboard. */
const deployPage = async () => {
  const db = await openDatabase({ url: turso.url, authToken: turso.token });
  const password = copied.find((text) => /^\w{6}(-\w{6}){3}$/.test(text)) ?? 'another password';
  page = await startServer({ db, host: '0.0.0.0', port: 0, password, address: 'http://localhost:1' });
  await page.app.close();
  page = await startServer({ db, host: '0.0.0.0', port: page.port, password, address: `http://localhost:${page.port}` });
  await setMeta(db, 'page_url', `http://localhost:${page.port}`);
  closePage = () => db.$client.close();
  return `http://localhost:${page.port}`;
};

beforeEach(async () => {
  home = createHome();
  turso = await fakeTurso('very-secret-token');
  [shown, errors, copied, answers] = [[], [], [], []];
  opened.length = 0;
  vi.spyOn(console, 'error').mockImplementation((line) => void errors.push(String(line)));
  vi.spyOn(console, 'log').mockImplementation(say);
  home.prompt('a', 'shop', `${new Date().toLocaleDateString('sv')} 00:00`, 'work');
  await runDaily({ provider: mockAi() });
});
afterEach(async () => {
  await page?.app.close();
  closePage();
  closePage = () => {};
  page = undefined;
  await turso.stop();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  home.remove();
});

test('goes from a local log to an online page', async () => {
  answers = [
    ...database(),
    [/Delete the old copy/, true],
    [/running already/, false],
    [/saved it/, ''],
    [/asks for the values/, ''],
    [/DATABASE_URL is on your clipboard/, ''],
    [/DATABASE_AUTH_TOKEN is on your clipboard/, ''],
    [/EVDNT_PASSWORD is on your clipboard/, ''],
    [/says Live/, ''],
    [/Address/, () => deployPage()],
  ];
  await online();
  expect(errors).toEqual([]);
  expect(answers).toEqual([]);
  const [url, token, password, last] = copied;
  expect([url, token, last]).toEqual([turso.url, turso.token, '']);
  const text = shown.join('\n');
  expect(text).not.toContain(turso.token);
  expect(text.split(password!)).toHaveLength(2);
  expect(text).toMatch(/All \d+ rows arrived unchanged/);
  expect(existsSync(file())).toBe(false);
  expect(config()).toEqual({ databaseUrl: turso.url, databaseAuthToken: turso.token, dashboardUrl: `http://localhost:${page!.port}` });
  expect(readFileSync(join(home.home, '.evdnt/config.json'), 'utf8')).not.toContain(password);
  expect(await titles({ url: turso.url, authToken: turso.token })).toEqual(['Cart']);

  // From now on evdnt opens the page and exits.
  opened.length = 0;
  await openDashboard();
  expect(opened).toEqual([`http://localhost:${page!.port}`]);
});

test('can be stopped at each step, and goes on there', async () => {
  answers = [[/Database URL/, turso.url], [/Database token/, stop]];
  await online();
  expect(errors.join()).toContain('To go on, run: evdnt online');
  expect(existsSync(join(home.home, '.evdnt/config.json'))).toBe(false);

  answers = [...database(), [/Delete the old copy/, stop]];
  await online();
  expect(config()).toMatchObject({ databaseUrl: turso.url, online: { step: 'cleanup' } });

  answers = [[/Delete the old copy/, false], [/running already/, stop]];
  await online();
  expect(existsSync(file())).toBe(true);
  expect(config()).toMatchObject({ online: { step: 'page' } });

  answers = [[/running already/, true], [/Address/, () => deployPage()]];
  await online();
  expect(config()).toHaveProperty('dashboardUrl');
  expect(answers).toEqual([]);
});

test('a copy that lost the connection leaves the local log in use, and starts over', async () => {
  const start = turso.requests;
  turso.beforeRequest = (n) => (turso.isOffline = n > start + 12);
  answers = database();
  await online();
  expect(errors.join()).toMatch(/lost while copying.*unchanged|does not answer/);
  expect(config()).not.toHaveProperty('databaseUrl');
  expect(await titles({})).toEqual(['Cart']);

  turso.beforeRequest = () => {};
  turso.isOffline = false;
  answers = [[/entered last time/, true], [/Delete the old copy/, stop]];
  await online();
  expect(config()).toMatchObject({ databaseUrl: turso.url, online: { step: 'cleanup' } });
  expect(await titles({ url: turso.url, authToken: turso.token })).toEqual(['Cart']);
});

test('stops at a database of another program', async () => {
  const db = connectDatabase({ url: turso.url, authToken: turso.token });
  await db.$client.execute('create table customers (id text)');
  answers = database();
  await online();
  expect(errors.join()).toContain('tables of another program');
  const { rows } = await db.$client.execute('select name from sqlite_master');
  expect(rows).toHaveLength(1);
  db.$client.close();
  expect(existsSync(join(home.home, '.evdnt/config.json'))).toBe(false);
});

test('a second laptop joins the log that is there, only after a yes', async () => {
  const other = await openDatabase({ url: turso.url, authToken: turso.token });
  const local = home.home;
  home.write('second/.keep', '');
  vi.stubEnv('EVDNT_HOME', join(local, 'second'));
  home.write('second/config.json', JSON.stringify({ databaseUrl: turso.url, databaseAuthToken: turso.token }));
  const ai = mockAi();
  ai.onDay = () => [item('From the first laptop')];
  await runDaily({ provider: ai });
  vi.stubEnv('EVDNT_HOME', '');
  other.$client.close();
  const address = await deployPage();

  answers = [...database(), [/Join the online log/, false]];
  await online();
  expect(config()).not.toHaveProperty('databaseUrl');
  answers = [[/entered last time/, true], [/Join the online log/, true], [/Use your page at/, true]];
  await online();
  expect(errors.slice(1)).toEqual([]);
  expect(config()).toMatchObject({ databaseUrl: turso.url, dashboardUrl: address });
  expect(await titles({ url: turso.url, authToken: turso.token })).toEqual(['From the first laptop']);
  expect(existsSync(file())).toBe(true);
});

test('a refused token is explained without showing it', async () => {
  answers = [[/Database URL/, turso.url], [/Database token/, 'wrong-secret']];
  await online();
  expect(errors).toEqual([expect.stringContaining('refused the token')]);
  expect([...shown, ...errors].join()).not.toContain('wrong-secret');
});

test('an open dashboard has to be closed first', async () => {
  answers = database();
  await onlineCommand({ ui, openBrowser: () => {}, findDashboard: async () => 'http://localhost:4000' });
  expect(errors.join()).toContain('Press Ctrl+C in its terminal');
});

test('passwords and database addresses', () => {
  expect(createPassword()).toMatch(/^[a-z2-9]{6}(-[a-z2-9]{6}){3}$/);
  expect(createPassword()).not.toBe(createPassword());
  expect(toDatabaseUrl(' libsql://evdnt-me.turso.io/ ')).toBe('libsql://evdnt-me.turso.io');
  for (const bad of ['evdnt', 'http://evdnt.turso.io', 'libsql://x.io?authToken=1', 'file:x.db', 'https://a:b@x.io']) {
    expect(toDatabaseUrl(bad), bad).toBeUndefined();
  }
});
