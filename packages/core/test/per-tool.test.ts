import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client/sqlite3';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { meta, openDatabase, runDaily, workItems, type AiProvider, type AiSetup } from '../src/index';
import { createHome, fail, item, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-10T18:00'));
  home = createHome();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

const dbFile = () => join(home.home, '.evdnt/evdnt.db');
const setupOf = (writers: Record<string, AiProvider>, main?: AiProvider, mainMissing?: string): AiSetup => ({
  writer: (tool) => writers[tool],
  main,
  mainMissing,
  all: () => [...new Set([...Object.values(writers), ...(main ? [main] : [])])],
});

test('a day saved before parts is not written again, and its unfinished mark is answered by its part', async () => {
  const ai = mockAi();
  home.prompt('a', 'shop', '2026-03-10 10:00', 'work');
  home.prompt('b', 'shop', '2026-03-09 10:00', 'older work');
  await runDaily({ provider: ai });
  // As an older evdnt saved it: one key per project day, without the part.
  const db = await openDatabase();
  const rows = await db.select().from(meta);
  for (const row of rows) {
    if (row.key.startsWith('saved:') && row.key.endsWith(':claude_code')) {
      await db.delete(meta).where(eqKey(row.key));
      const legacy = row.key.slice(0, -':claude_code'.length);
      await db.insert(meta).values({ key: row.key.includes('2026-03-09') ? `unfinished:${legacy.slice(6)}` : legacy, value: row.value });
    }
  }
  db.$client.close();
  const days = ai.dayInputs.length;
  home.prompt('c', 'other', '2026-03-10 12:00', 'new project');
  const result = await runDaily({ provider: ai });
  // The new project and the day marked unfinished; the finished day is left as it was.
  expect(result.finished).toBe(2);
  const written = ai.dayInputs.slice(days);
  expect(written).toHaveLength(2);
  expect(written.join()).toContain('older work');
  expect(written.join()).toContain('new project');
  const after = await openDatabase();
  const keys = (await after.select().from(meta)).map((r) => r.key).filter((k) => k.startsWith('unfinished:'));
  after.$client.close();
  expect(keys).toEqual([]);
});

test('a usage limit of one tool keeps the other going, and reports wait only for the main AI', async () => {
  const claude = mockAi();
  const codex = mockAi();
  codex.onDay = () => fail('usage_limit', 'Codex limit reached.');
  home.prompt('a', 'shop', '2026-03-10 10:00', 'Claude work');
  writeCodex('shop', '2026-03-10T11:00', 'Codex work');
  const events: string[] = [];
  const result = await runDaily({
    setup: setupOf({ claude_code: claude, codex }, claude),
    onEvent: (e) => e.type === 'warning' && events.push(e.text),
  });
  expect(result).toMatchObject({ finished: 1, unfinished: 1 });
  expect(result.aiProblem).toBeUndefined();
  expect(result.stopped).toEqual([{ name: 'mock', reason: 'Codex limit reached.', cause: 'usage_limit' }]);
  expect(events.filter((e) => e.includes('stopped'))).toHaveLength(1);
  expect(claude.dayInputs.join()).not.toContain('Codex work');
});

test('without a main AI, a day with only commits waits and says why', async () => {
  const claude = mockAi();
  home.git('shop', '2026-03-10 09:00', 'init', '-q');
  home.git('shop', '2026-03-10 09:00', 'commit', '-q', '--allow-empty', '-m', 'Add cart');
  home.prompt('a', 'shop', '2026-03-09 10:00', 'Claude work');
  const warnings: string[] = [];
  const result = await runDaily({
    setup: setupOf({ claude_code: claude }, undefined, 'Nobody chose a main AI.'),
    onEvent: (e) => e.type === 'warning' && warnings.push(e.text),
  });
  expect(warnings[0]).toMatch(/^Nobody chose a main AI\. Reports, months from commits and days with only commits wait/);
  expect(result).toMatchObject({ finished: 1, unfinished: 1, reports: 0 });
  expect(claude.dayInputs.join()).not.toContain('Add cart');
});

test('the database is backed up before a migration, and older Claude Code entries get their tool', async () => {
  const ai = mockAi();
  ai.onDay = () => [item('Cart')];
  home.prompt('a', 'shop', '2026-03-10 10:00', 'work');
  await runDaily({ provider: ai });
  // Back to the database of the version before this one.
  const client = createClient({ url: pathToFileURL(dbFile()).href });
  await client.execute('ALTER TABLE work_items DROP COLUMN tool');
  await client.execute('DELETE FROM __drizzle_migrations WHERE created_at = (SELECT max(created_at) FROM __drizzle_migrations)');
  client.close();

  const db = await openDatabase();
  const items = await db.select().from(workItems);
  db.$client.close();
  expect(items.map((i) => [i.title, i.tool])).toEqual([['Cart', 'claude_code']]);
  const backup = `${dbFile()}.before-0005_add_item_tool.bak`;
  expect(existsSync(backup)).toBe(true);
  const copy = createClient({ url: pathToFileURL(backup).href });
  const rows = await copy.execute('SELECT title FROM work_items');
  copy.close();
  expect(rows.rows.map((r) => r.title)).toEqual(['Cart']);
});

function writeCodex(folder: string, at: string, prompt: string) {
  const timestamp = new Date(at).toISOString();
  const rows = [
    { timestamp, type: 'session_meta', payload: { id: `codex-${at}`, cwd: join(home.home, folder), history_mode: 'paginated' } },
    {
      timestamp,
      type: 'event_msg',
      payload: { type: 'item_completed', item: { type: 'UserMessage', id: 'u', content: [{ type: 'text', text: prompt }] } },
    },
  ];
  home.write(`.codex/sessions/2026/03/10/rollout-${at.replace(/\D/g, '')}.jsonl`, rows.map((r) => `${JSON.stringify(r)}\n`).join(''));
}

function eqKey(key: string) {
  return eq(meta.key, key);
}
