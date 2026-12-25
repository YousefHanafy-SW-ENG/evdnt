import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  checkCopy, checkPage, commits, connectDatabase, copyLog, days, getMeta, inspectDatabase, isDatabaseNewer, meta, onlineProblem,
  openDatabase, projects, runDaily, runDoctor, sessions, setMeta, toPageUrl, workItems, type Database,
} from '../src/index';
import { createHome, item, mockAi } from './daily-setup';
import { fakeTurso } from './fake-turso';

let home: ReturnType<typeof createHome>;
let turso: Awaited<ReturnType<typeof fakeTurso>>;
const open: Database[] = [];
const connect = async (options: Parameters<typeof openDatabase>[0]) => {
  const db = await openDatabase(options);
  open.push(db);
  return db;
};
const online = () => connect({ url: turso.url, authToken: turso.token });
const useOnline = (more = {}) =>
  home.write('.evdnt/config.json', JSON.stringify({ databaseUrl: turso.url, databaseAuthToken: turso.token, ...more }));

beforeEach(async () => {
  home = createHome();
  turso = await fakeTurso();
});
afterEach(async () => {
  for (const db of open.splice(0)) db.$client.close();
  await turso.stop();
  vi.unstubAllEnvs();
  home.remove();
});

/** A log with awkward values, and more rows than one read or write takes. */
async function fillLog(db: Database) {
  const [project] = await db.insert(projects).values({ name: "it's «ü» 🙂", repoKey: 'r', client: null }).returning();
  const projectId = project!.id;
  const now = new Date(1_798_000_000_123);
  for (let i = 0; i < 130; i++) {
    const date = `2026-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + Math.floor(i / 12)).padStart(2, '0')}`;
    const [day] = await db.insert(days).values({ date, projectId, summaryMd: 'line\nline "x" \\' }).returning();
    await db.insert(workItems).values({ projectId, dayId: day!.id, title: `T${i}`, type: 'Feature', firstDate: date, lastDate: date, tech: ['a', "b'c"], star: i % 2 === 0 });
  }
  await db.insert(sessions).values({
    projectId, source: 'claude_code', externalId: 'e', account: 'a', machine: 'm', startedAt: now, endedAt: now, promptCount: 3, extractText: 'x'.repeat(700_000),
  });
  await db.insert(commits).values({ projectId, sha: 's', committedAt: now, message: 'm', filesChanged: 1, insertions: 2, deletions: 0 });
  await db.insert(meta).values({ key: 'last_run_at:m:/x', value: 'y' });
}

describe('copying a log', () => {
  test('brings every row unchanged, and notices any difference', async () => {
    const local = await connect({});
    await fillLog(local);
    const target = await online();
    expect(await inspectDatabase(target)).toBe('empty');
    await copyLog(local, target);
    expect(await inspectDatabase(target)).toBe('partial');
    expect(await checkCopy(local, target)).toBe(1 + 130 + 130 + 3);
    expect(await inspectDatabase(target)).toBe('log');

    await target.$client.execute("update work_items set star = 1 - star where title = 'T77'");
    expect(await checkCopy(local, target)).toBeUndefined();
    await target.$client.execute("update work_items set star = 1 - star where title = 'T77'");
    expect(await checkCopy(local, target)).toBe(264);
    await target.$client.execute("delete from commits");
    expect(await checkCopy(local, target)).toBeUndefined();
  });

  test('starts over after the connection was lost', async () => {
    const local = await connect({});
    await fillLog(local);
    const target = await online();
    const start = turso.requests;
    turso.beforeRequest = (n) => (turso.isOffline = n === start + 5);
    await expect(copyLog(local, target)).rejects.toSatisfy((e) => onlineProblem(e) === 'offline');
    expect(await inspectDatabase(target)).toBe('partial');
    await copyLog(local, target);
    expect(await checkCopy(local, target)).toBe(264);
  });

  test('never touches the tables of another program', async () => {
    const db = connectDatabase({ url: turso.url, authToken: turso.token });
    open.push(db);
    expect(await inspectDatabase(db)).toBe('empty');
    await db.$client.execute('create table projects (id text)');
    expect(await inspectDatabase(db)).toBe('other');
    await db.$client.execute('drop table projects');
    await openDatabase({ url: turso.url, authToken: turso.token }).then((d) => d.$client.close());
    await db.$client.execute('create table customers (id text)');
    expect(await inspectDatabase(db)).toBe('other');
  });
});

describe('a daily run with an online database', () => {
  const today = () => `${new Date().toLocaleDateString('sv')} 00:00`;

  test('saves there, also the time zone, in few requests', async () => {
    useOnline();
    for (let i = 0; i < 40; i++) home.prompt(`s${i}`, 'shop', today(), 'work');
    const ai = mockAi();
    let before = 0;
    ai.onDay = () => {
      before = turso.requests;
      return Array.from({ length: 20 }, (_, i) => item(`Entry ${i}`));
    };
    await runDaily({ provider: ai });
    // Turso allows five seconds for a transaction, so its length may not grow with the work of a day.
    expect(turso.requests - before).toBeLessThan(45);
    const db = await online();
    expect(await db.select().from(workItems)).toHaveLength(20);
    expect(await db.select().from(sessions)).toHaveLength(40);
    expect(await getMeta(db, 'time_zone')).toBe('America/New_York');
  });

  test('without internet it says that nothing is lost, and asks no AI', async () => {
    useOnline();
    home.prompt('a', 'shop', today(), 'work');
    turso.isOffline = true;
    const ai = mockAi();
    await expect(runDaily({ provider: ai })).rejects.toThrow(/Nothing is lost.*Run evdnt again later/);
    expect(ai.calls).toBe(0);
    turso.isOffline = false;
    expect((await runDaily({ provider: ai })).finished).toBe(1);
  });

  test('losing the connection halfway keeps what is saved', async () => {
    useOnline();
    home.prompt('a', 'shop', today(), 'work');
    const ai = mockAi();
    ai.onDay = () => {
      turso.isOffline = true;
      return [item('Cart')];
    };
    await expect(runDaily({ provider: ai })).rejects.toThrow('Nothing is lost');
    turso.isOffline = false;
    ai.onDay = () => [item('Cart')];
    await runDaily({ provider: ai });
    expect(await (await online()).select().from(workItems)).toHaveLength(1);
  });

  test('a refused token and a newer database are explained', async () => {
    useOnline({ databaseAuthToken: 'wrong-token' });
    await expect(runDaily({ provider: mockAi() })).rejects.toThrow(/refused the token.*evdnt doctor/);
    const db = await online();
    expect(await isDatabaseNewer(db)).toBe(false);
    await db.$client.execute("insert into __drizzle_migrations (hash, created_at) values ('x', 9999999999999)");
    expect(await isDatabaseNewer(db)).toBe(true);
    useOnline();
    await expect(runDaily({ provider: mockAi() })).rejects.toThrow('saved by a newer evdnt');
  });
});

test('words in the data of a failed query are not taken for a problem with the connection', () => {
  const error = new Error('Failed query: insert ... params: auth timeout 404', { cause: new Error('UNIQUE constraint failed') });
  expect(onlineProblem(error)).toBe('other');
});

test('page addresses', () => {
  expect(toPageUrl(' https://Evdnt-1.onrender.com/login?x=1 ')).toBe('https://evdnt-1.onrender.com');
  expect(toPageUrl('evdnt-1.onrender.com')).toBe('https://evdnt-1.onrender.com');
  expect(toPageUrl('http://localhost:4000')).toBe('http://localhost:4000');
  for (const bad of ['', 'evdnt', 'http://evdnt.example.com', 'https://a:b@evdnt.example.com', 'javascript:1']) {
    expect(toPageUrl(bad), bad).toBeUndefined();
  }
});

describe('the online page', () => {
  const answers = (replies: Record<string, () => Response>) =>
    vi.stubGlobal('fetch', async (url: string) => (replies[new URL(url).pathname] ?? (() => new Response('', { status: 404 })))());
  afterEach(() => vi.unstubAllGlobals());
  const up = { '/healthz': () => new Response('evdnt is running') };
  const check = () => checkPage('https://log.example.com', { waitMs: 0 });

  test('has to be evdnt, and has to refuse visitors', async () => {
    answers({ ...up, '/api/days': () => new Response('', { status: 401 }) });
    expect(await check()).toEqual({ status: 'ok' });
    answers({ ...up, '/api/days': () => Response.json({ days: [] }) });
    expect(await check()).toMatchObject({ text: expect.stringContaining('without a password') });
    answers({ ...up, '/api/days': () => Response.json({ error: { code: 'old_version' } }, { status: 503 }) });
    expect(await check()).toMatchObject({ text: expect.stringContaining('older evdnt') });
    answers({ '/healthz': () => new Response('<html>') });
    expect(await check()).toMatchObject({ text: expect.stringContaining('no evdnt page') });
    answers({ '/healthz': () => new Response('', { status: 502 }) });
    expect(await check()).toMatchObject({ text: expect.stringContaining('does not answer') });
  });

  test('doctor checks it, and that both use one database', async () => {
    const url = 'https://log.example.com';
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (input: string | Request, init?: RequestInit) => {
      if (!String(input).startsWith(url)) return real(input, init);
      return String(input).endsWith('/healthz') ? up['/healthz']() : new Response('', { status: 401 });
    });
    const page = async () => (await runDoctor({ provider: mockAi(), pageWaitMs: 0 })).find((c) => c.name === 'Online page');
    expect(await page()).toBeUndefined();
    useOnline({ online: { step: 'page' } });
    expect(await page()).toMatchObject({ status: 'warning', fix: expect.stringContaining('evdnt online') });
    useOnline({ dashboardUrl: url });
    const db = await online();
    expect(await page()).toMatchObject({ status: 'problem', text: expect.stringContaining('does not use the database') });
    await setMeta(db, 'page_url', url);
    expect(await page()).toMatchObject({ status: 'ok' });
  });
});
