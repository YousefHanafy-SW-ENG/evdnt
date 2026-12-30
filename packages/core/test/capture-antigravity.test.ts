import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client/sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { AntigravitySource, captureDays, captureSessions, dayWindow } from '../src/index';

const fixtures = fileURLToPath(new URL('./fixtures/antigravity', import.meta.url));
const day1 = dayWindowIn('2026-03-02');
const day2 = dayWindowIn('2026-03-03');

let home: string;

function dayWindowIn(date: string) {
  process.env.TZ = 'America/New_York';
  return dayWindow(date);
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'evdnt-agy-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('TZ', 'America/New_York');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

function transcript(id: string, folder = '.gemini/antigravity-cli') {
  const path = join(home, folder, 'brain', id, '.system_generated', 'logs', 'transcript.jsonl');
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

async function writeSummariesDb(
  rows: { id: string; workspaces: string[]; parentId?: string; depth?: number; nonTopLevel?: number }[],
  folder = '.gemini/antigravity-cli',
) {
  const dbPath = join(home, folder, 'conversation_summaries.db');
  mkdirSync(dirname(dbPath), { recursive: true });
  const client = createClient({ url: pathToFileURL(dbPath).href });
  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        workspace_uris TEXT NOT NULL,
        parent_conversation_id TEXT NOT NULL DEFAULT '',
        nesting_depth INTEGER NOT NULL DEFAULT 0,
        non_top_level INTEGER NOT NULL DEFAULT 0
      )
    `);
    for (const row of rows) {
      await client.execute({
        sql: `INSERT INTO conversation_summaries (conversation_id, workspace_uris, parent_conversation_id, nesting_depth, non_top_level)
              VALUES (?, ?, ?, ?, ?)`,
        args: [
          row.id,
          JSON.stringify(row.workspaces.map((w) => pathToFileURL(w).href)),
          row.parentId ?? '',
          row.depth ?? 0,
          row.nonTopLevel ?? 0,
        ],
      });
    }
  } finally {
    client.close();
  }
}

const source = (...folders: [label: string, path: string][]) =>
  new AntigravitySource(
    (folders.length > 0 ? folders : [['cli', '~/.gemini/antigravity-cli'] as const]).map(([label, path]) => ({
      label,
      path,
    })),
  );

test('keeps only prompts, replies, commands and files touched, in order', async () => {
  copyFileSync(join(fixtures, 'session.jsonl'), transcript('conv-orders'));
  await writeSummariesDb([{ id: 'conv-orders', workspaces: ['/work/bakery-site'] }]);

  const { projects } = await captureSessions([source()], day1);
  expect(projects).toHaveLength(1);
  const [session] = projects[0]!.sessions;
  expect(session).toMatchObject({
    source: 'antigravity',
    externalId: 'conv-orders',
    account: 'cli',
    cwd: '/work/bakery-site',
    promptCount: 2,
    startedAt: new Date('2026-03-02T15:00:00.000Z'),
    endedAt: new Date('2026-03-03T04:30:00.000Z'),
  });
  expect(session!.extract.text).toBe(
    [
      'User: Add an order form to the bakery page',
      "$ cat > notes.txt <<'EOF' …\nnpm test",
      'Antigravity: I added the order form to src/order.html.',
      'User: Late night footer tweak',
      'Files touched:\n- notes.txt\n- src/order.html',
    ].join('\n\n'),
  );
  expect(session!.extract.filesTouched).toEqual(['notes.txt', 'src/order.html']);
});

test('splits a session over two local days without counting anything twice', async () => {
  copyFileSync(join(fixtures, 'session.jsonl'), transcript('conv-orders'));
  await writeSummariesDb([{ id: 'conv-orders', workspaces: ['/work/bakery-site'] }]);

  const { days } = await captureDays([source()], { start: day1.start, end: day2.end });
  expect([...days.keys()].sort()).toEqual(['2026-03-02', '2026-03-03']);
  expect(days.get('2026-03-02')![0]!.promptCount).toBe(2);
  expect(days.get('2026-03-03')![0]!.promptCount).toBe(1);
  expect(days.get('2026-03-03')![0]!.extract.text).toBe(
    'User: Next day: add opening hours\n\nAntigravity: Opening hours added.',
  );
});

test("skips subagent conversations, workspace-less chats, and ignores evdnt's own AI calls", async () => {
  copyFileSync(join(fixtures, 'session.jsonl'), transcript('conv-sub'));
  copyFileSync(join(fixtures, 'session.jsonl'), transcript('conv-own'));
  copyFileSync(join(fixtures, 'session.jsonl'), transcript('conv-general'));
  await writeSummariesDb([
    { id: 'conv-sub', workspaces: ['/work/bakery-site'], parentId: 'conv-root', depth: 1, nonTopLevel: 1 },
    { id: 'conv-own', workspaces: [join(home, '.evdnt', 'ai')] },
    { id: 'conv-general', workspaces: [] },
  ]);
  const capture = await captureSessions([source()], day1);
  expect(capture.projects).toEqual([]);
  expect(capture.unreadable).toEqual([]);
});

test('counts broken lines, skips stale files, deduplicates symlinks, and reports unreadable DB', async () => {
  const file = transcript('conv-orders');
  copyFileSync(join(fixtures, 'session.jsonl'), file);
  appendFileSync(file, 'broken json\nnull\n');
  await writeSummariesDb([{ id: 'conv-orders', workspaces: ['/work/bakery-site'] }]);

  const stale = transcript('conv-old');
  copyFileSync(join(fixtures, 'session.jsonl'), stale);
  const before = new Date('2026-03-01T12:00:00Z');
  utimesSync(stale, before, before);

  symlinkSync(join(home, '.gemini/antigravity-cli'), join(home, '.gemini/antigravity-link'));
  const both = source(['cli', '~/.gemini/antigravity-cli'], ['link', '~/.gemini/antigravity-link']);
  const capture = await captureSessions([both], day1);
  expect(capture.brokenLines).toBe(2);
  expect(capture.projects).toHaveLength(1);
  expect(capture.projects[0]!.sessions).toHaveLength(1);
  expect(capture.projects[0]!.sessions[0]!.account).toBe('cli');

  // Corrupt DB on one account is reported in unreadable and does not block other healthy accounts.
  const brokenDir = join(home, '.gemini/antigravity-broken');
  mkdirSync(join(brokenDir, 'brain'), { recursive: true });
  writeFileSync(join(brokenDir, 'conversation_summaries.db'), 'not a sqlite db');
  const mixed = await captureSessions(
    [source(['broken', '~/.gemini/antigravity-broken'], ['cli', '~/.gemini/antigravity-cli'])],
    day1,
  );
  expect(mixed.unreadable).toEqual([join(brokenDir, 'conversation_summaries.db')]);
  expect(mixed.projects).toHaveLength(1);
});

test('reports missing workspace metadata and incompatible DB schema instead of silently dropping sessions', async () => {
  // Missing DB entirely: transcript with no inline cwd is reported in unreadable.
  const orphan = transcript('conv-orphan', '.gemini/antigravity-no-db');
  copyFileSync(join(fixtures, 'session.jsonl'), orphan);
  const missing = await captureSessions([source(['no-db', '~/.gemini/antigravity-no-db'])], day1);
  expect(missing.projects).toEqual([]);
  expect(missing.unreadable).toEqual([expect.stringContaining('missing workspace metadata')]);

  // Incompatible DB schema is reported explicitly.
  const badSchemaDir = join(home, '.gemini/antigravity-bad-schema');
  mkdirSync(join(badSchemaDir, 'brain'), { recursive: true });
  const badDbPath = join(badSchemaDir, 'conversation_summaries.db');
  const client = createClient({ url: pathToFileURL(badDbPath).href });
  try {
    await client.execute('CREATE TABLE conversation_summaries (id TEXT PRIMARY KEY)');
  } finally {
    client.close();
  }
  const badSchema = await captureSessions([source(['bad', '~/.gemini/antigravity-bad-schema'])], day1);
  expect(badSchema.unreadable).toEqual([expect.stringContaining('incompatible conversation_summaries schema')]);
});

test("evdnt's own calls are skipped without being reported, also without any workspace metadata", async () => {
  const at = '2026-03-02T15:00:00.000Z';
  const own = [
    // A call made through stream-json may not be marked as typed by the user.
    { step_index: 0, source: 'USER_API', type: 'USER_INPUT', created_at: at, content: 'You write my work log. The input is one project.\n\n<work_data>\nUser: fix the cart\n</work_data>' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', created_at: at, content: '{"summary":"I worked.","items":[]}' },
  ];
  // No conversation_summaries.db at all, and no folder in the transcript.
  writeFileSync(transcript('conv-own-call', '.gemini/antigravity-no-db'), own.map((r) => `${JSON.stringify(r)}\n`).join(''));
  const capture = await captureSessions([source(['no-db', '~/.gemini/antigravity-no-db'])], day1);
  expect(capture.projects).toEqual([]);
  expect(capture.unreadable).toEqual([]);

  // A prompt of the user's own that merely starts the same way is still work.
  const mine = [{ ...own[0], source: 'USER_EXPLICIT', content: 'You write my work log. Please improve the prompt.' }, own[1]];
  writeFileSync(transcript('conv-mine'), mine.map((r) => `${JSON.stringify(r)}\n`).join(''));
  await writeSummariesDb([{ id: 'conv-mine', workspaces: ['/work/evdnt'] }]);
  const work = await captureSessions([source()], day1);
  expect(work.projects.map((p) => p.cwd)).toEqual(['/work/evdnt']);
});

test('detect returns only existing Antigravity folders', async () => {
  mkdirSync(join(home, '.gemini/antigravity-cli/brain'), { recursive: true });
  const both = source(['cli', '~/.gemini/antigravity-cli'], ['desktop', '~/.gemini/antigravity']);
  expect((await both.detect()).map((f) => f.label)).toEqual(['cli']);
});
