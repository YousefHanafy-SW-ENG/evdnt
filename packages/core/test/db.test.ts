import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  commits,
  days,
  meta,
  newId,
  openDatabase,
  projects,
  reports,
  sessions,
  workItems,
  type Database,
} from '../src/index';

let home: string;
let db: Database;

// Every test gets a temporary home folder, so the default path never reaches the real ~/.evdnt.
beforeEach(async () => {
  home = mkdtempSync(join(tmpdir(), 'evdnt test-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('DATABASE_AUTH_TOKEN', '');
  expect(homedir()).toBe(home);
  db = await openDatabase();
});

afterEach(() => {
  db.$client.close();
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const at = new Date('2026-12-20T10:00:00.123Z');

async function addProject(repoKey = 'github.com/me/app') {
  const [row] = await db.insert(projects).values({ name: 'app', repoKey }).returning();
  return row!;
}

async function addDay(projectId: string, date = '2026-12-20') {
  const [row] = await db.insert(days).values({ projectId, date, summaryMd: 'Did it' }).returning();
  return row!;
}

const session = (projectId: string) => ({
  projectId,
  source: 'claude_code' as const,
  externalId: 'abc',
  account: 'personal',
  machine: 'laptop',
  startedAt: at,
  endedAt: at,
  promptCount: 3,
  extractText: 'text',
});

const commit = (projectId: string) => ({
  projectId,
  sha: 'deadbeef',
  committedAt: at,
  message: 'Fix',
  filesChanged: 1,
  insertions: 2,
  deletions: 3,
});

const report = { period: 'week' as const, periodStart: '2026-12-14', headline: 'Good', highlights: [{ itemId: 'i', projectId: 'p', title: 'Cart', text: 'Works' }]};

async function expectUniqueError(insert: PromiseLike<unknown>, columns: string) {
  const error = await Promise.resolve(insert).then(
    () => undefined,
    (e: Error) => e,
  );
  expect(String(error?.cause)).toContain(`UNIQUE constraint failed: ${columns}`);
}

test('projects: insert and read', async () => {
  const row = await addProject();
  expect(await db.select().from(projects)).toEqual([row]);
  expect(row).toMatchObject({ name: 'app', client: null, hidden: false });
  expect(row.createdAt).toBeInstanceOf(Date);
});

test('sessions: insert and read', async () => {
  const values = session((await addProject()).id);
  await db.insert(sessions).values(values);
  expect(await db.select().from(sessions)).toEqual([{ id: expect.any(String), ...values }]);
});

test('commits: insert and read', async () => {
  const values = commit((await addProject()).id);
  await db.insert(commits).values(values);
  expect(await db.select().from(commits)).toEqual([{ id: expect.any(String), ...values }]);
});

test('days: insert and read', async () => {
  const row = await addDay((await addProject()).id);
  expect(await db.select().from(days)).toEqual([row]);
  expect(row).toMatchObject({ date: '2026-12-20', summaryMd: 'Did it' });
});

test('work_items: insert and read, with JSON lists and defaults', async () => {
  const project = await addProject();
  const day = await addDay(project.id);
  await db.insert(workItems).values({
    projectId: project.id,
    dayId: day.id,
    title: 'Add login',
    type: 'feature',
    tech: ['TypeScript', 'Fastify'],
    star: true,
    firstDate: '2026-12-20',
    lastDate: '2026-12-20',
  });
  expect(await db.select().from(workItems)).toMatchObject([
    {
      title: 'Add login',
      problem: '',
      tech: ['TypeScript', 'Fastify'],
      skills: [],
      editedFields: [],
      star: true,
      usedInInterview: false,
      hidden: false,
    },
  ]);
});

test('reports: insert and read', async () => {
  await db.insert(reports).values(report);
  expect(await db.select().from(reports)).toMatchObject([{ ...report, edited: false }]);
});

test('meta: insert and read', async () => {
  await db.insert(meta).values({ key: 'k', value: 'v' });
  expect(await db.select().from(meta)).toEqual([{ key: 'k', value: 'v' }]);
});

test('projects are unique on repo_key', async () => {
  await addProject();
  await expectUniqueError(addProject(), 'projects.repo_key');
  await addProject('github.com/me/other');
});

test('sessions are unique on source + external_id', async () => {
  const values = session((await addProject()).id);
  await db.insert(sessions).values(values);
  await expectUniqueError(
    db.insert(sessions).values({ ...values, account: 'work' }),
    'sessions.source, sessions.external_id',
  );
  await db.insert(sessions).values({ ...values, source: 'codex' });
});

test('commits are unique on project_id + sha', async () => {
  const values = commit((await addProject()).id);
  await db.insert(commits).values(values);
  await expectUniqueError(db.insert(commits).values(values), 'commits.project_id, commits.sha');
  await db.insert(commits).values(commit((await addProject('fork')).id));
});

test('days are unique on date + project_id', async () => {
  const { id } = await addProject();
  await addDay(id);
  await expectUniqueError(addDay(id), 'days.date, days.project_id');
  await addDay(id, '2026-12-21');
  await addDay((await addProject('other')).id);
});

test('reports are unique on period + period_start', async () => {
  await db.insert(reports).values(report);
  await expectUniqueError(
    db.insert(reports).values(report),
    'reports.period, reports.period_start',
  );
  await db.insert(reports).values({ ...report, period: 'month' });
});

test('a row cannot point to a missing project', async () => {
  await expect(addDay(newId())).rejects.toMatchObject({
    cause: { message: expect.stringContaining('FOREIGN KEY constraint failed') },
  });
});

test('opening twice keeps the data and does not migrate again', async () => {
  const history = sql`select hash, created_at from __drizzle_migrations`;
  const project = await addProject();
  const before = await db.all(history);
  db.$client.close();

  db = await openDatabase();
  expect(await db.all(history)).toEqual(before);
  expect(before.length).toBeGreaterThan(0);
  expect(await db.select().from(projects)).toEqual([project]);
});

test('the default database is in ~/.evdnt, readable by the owner only', () => {
  expect(statSync(join(home, '.evdnt', 'evdnt.db')).isFile()).toBe(true);
  if (process.platform !== 'win32') {
    expect(statSync(join(home, '.evdnt')).mode & 0o777).toBe(0o700);
  }
});

test('DATABASE_URL overrides the default and may use ~', async () => {
  vi.stubEnv('DATABASE_URL', 'file:~/elsewhere/log.db');
  const other = await openDatabase();
  other.$client.close();
  expect(statSync(join(home, 'elsewhere', 'log.db')).isFile()).toBe(true);
});

test('ids are UUIDv7 and sort by creation order', () => {
  const ids = Array.from({ length: 100 }, newId);
  expect(ids[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect([...ids].sort()).toEqual(ids);
});
