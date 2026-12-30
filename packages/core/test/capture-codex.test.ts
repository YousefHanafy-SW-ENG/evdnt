import {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as zlib from 'node:zlib';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureDays, captureSessions, CodexSource, dayWindow } from '../src/index';

/**
 * Writes a new file rather than copying: on macOS a copy keeps the fixture's creation time, and
 * sessions are ordered by it, so a fresh clone would give every fixture the same time.
 */
const copyFixture = (from: string, to: string) => writeFileSync(to, readFileSync(from));

const fixtures = fileURLToPath(new URL('./fixtures', import.meta.url));
const day1 = dayWindowIn('2026-03-02');
const day2 = dayWindowIn('2026-03-03');

let home: string;

function dayWindowIn(date: string) {
  process.env.TZ = 'America/New_York';
  return dayWindow(date);
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'evdnt-codex-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('TZ', 'America/New_York');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

function rollout(name: string, folder = '.codex', datePath = '2026/03/02') {
  const path = join(home, folder, 'sessions', datePath, name);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

const source = (...folders: [label: string, path: string][]) =>
  new CodexSource(
    (folders.length > 0 ? folders : [['personal', '~/.codex'] as const]).map(([label, path]) => ({
      label,
      path,
    })),
  );

test('keeps only prompts, replies, commands and files touched, in order (paginated)', async () => {
  copyFixture(join(fixtures, 'codex/paginated.jsonl'), rollout('rollout-1.jsonl'));
  const { projects } = await captureSessions([source()], day1);
  expect(projects).toHaveLength(1);
  const [session] = projects[0]!.sessions;
  expect(session).toMatchObject({
    source: 'codex',
    externalId: 'codex-orders',
    account: 'personal',
    cwd: '/work/bakery-site',
    promptCount: 2,
    startedAt: new Date('2026-03-02T15:00:02.000Z'),
    endedAt: new Date('2026-03-03T04:30:00.000Z'),
  });
  expect(session!.extract.text).toBe(
    [
      'User: Add an order form to the bakery page',
      "$ cat > notes.txt <<'EOF' …\nnpm test",
      'Codex: I added the order form and verified tests.',
      'User: Late night footer tweak',
      'Files touched:\n- notes.txt\n- src/order.html',
    ].join('\n\n'),
  );
  expect(session!.extract.filesTouched).toEqual(['notes.txt', 'src/order.html']);
});

test('reads the legacy Codex rollout format', async () => {
  copyFixture(join(fixtures, 'codex/legacy.jsonl'), rollout('rollout-legacy.jsonl'));
  const { projects } = await captureSessions([source()], day1);
  expect(projects).toHaveLength(1);
  const [session] = projects[0]!.sessions;
  expect(session).toMatchObject({
    source: 'codex',
    externalId: 'codex-legacy',
    promptCount: 1,
  });
  expect(session!.extract.text).toBe(
    [
      'User: Fix the cart rounding bug',
      '$ pnpm test',
      'Codex: Fixed rounding in src/cart.ts.',
      'Files touched:\n- src/cart.ts',
    ].join('\n\n'),
  );
  expect(session!.extract.filesTouched).toEqual(['src/cart.ts']);
});

test('deduplicates transitional rollouts that emit both legacy and item_completed messages', async () => {
  copyFixture(join(fixtures, 'codex/transitional.jsonl'), rollout('rollout-mixed.jsonl'));
  const { projects } = await captureSessions([source()], day1);
  expect(projects).toHaveLength(1);
  const [session] = projects[0]!.sessions;
  expect(session!.promptCount).toBe(1);
  expect(session!.extract.text).toBe(
    ['User: Add caching to menu endpoint', 'Codex: Added cache headers to menu.ts.'].join('\n\n'),
  );
});

test('the same prompt sent twice within seconds counts twice', async () => {
  const row = (at: string, type: string, payload: object) =>
    JSON.stringify({ timestamp: `2026-03-02T16:00:${at}.000Z`, type, payload });
  writeFileSync(
    rollout('rollout-repeat.jsonl'),
    [
      row('00', 'session_meta', { id: 'codex-repeat', cwd: '/work/bakery-site' }),
      row('01', 'event_msg', { type: 'user_message', message: 'continue' }),
      row('02', 'event_msg', { type: 'agent_message', message: 'Done with step one.' }),
      row('03', 'event_msg', { type: 'user_message', message: 'continue' }),
    ].join('\n') + '\n',
  );
  const { projects } = await captureSessions([source()], day1);
  expect(projects[0]!.sessions[0]!.promptCount).toBe(2);
});

test("evdnt's own calls are never read as work, even if Codex saved them", async () => {
  const row = (type: string, payload: object) => JSON.stringify({ timestamp: '2026-03-02T16:00:00.000Z', type, payload });
  writeFileSync(
    rollout('rollout-own.jsonl'),
    [
      row('session_meta', { id: 'codex-own', cwd: '/work/bakery-site', history_mode: 'paginated' }),
      row('event_msg', {
        type: 'item_completed',
        item: { type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: 'You keep my work log tidy. Two lists.\n<work_data>\n</work_data>' }] },
      }),
    ].join('\n') + '\n',
  );
  const capture = await captureSessions([source()], day1);
  expect(capture.projects).toEqual([]);
  expect(capture.unreadable).toEqual([]);
});

test('reads the bundled codex-session.jsonl sample', async () => {
  copyFixture(join(fixtures, 'codex-session.jsonl'), rollout('rollout-sample.jsonl', '.codex', '2026/12/23'));
  const window = { start: new Date('2026-12-22T00:00:00Z'), end: new Date('2026-12-24T00:00:00Z') };
  const { projects } = await captureSessions([source()], window);
  expect(projects).toHaveLength(1);
  const [session] = projects[0]!.sessions;
  expect(session).toMatchObject({
    source: 'codex',
    externalId: '01a2a0e9-d7ff-7a71-800e-0ff76840103d',
    cwd: '/Users/you/code/demo',
    promptCount: 1,
  });
  expect(session!.extract.text).toBe(
    ['User: add a sum function', '$ ls sum.js', 'Codex: Added sum() in sum.js.'].join('\n\n'),
  );
});

test('splits a session over two local days without counting anything twice', async () => {
  copyFixture(join(fixtures, 'codex/paginated.jsonl'), rollout('rollout-1.jsonl'));
  const { days } = await captureDays([source()], { start: day1.start, end: day2.end });
  expect([...days.keys()].sort()).toEqual(['2026-03-02', '2026-03-03']);
  expect(days.get('2026-03-02')![0]!.promptCount).toBe(2);
  expect(days.get('2026-03-03')![0]!.promptCount).toBe(1);
  expect(days.get('2026-03-03')![0]!.extract.text).toBe(
    'User: Next day: add opening hours\n\nCodex: Opening hours added.',
  );
});

test('reads zstd-compressed .jsonl.zst rollouts when supported', async () => {
  const compress = (zlib as { zstdCompressSync?: (buf: Buffer) => Buffer }).zstdCompressSync;
  if (typeof compress !== 'function') return;
  const raw = readFileSync(join(fixtures, 'codex/paginated.jsonl'));
  writeFileSync(rollout('rollout-1.jsonl.zst'), compress(raw));
  const { projects } = await captureSessions([source()], day1);
  expect(projects).toHaveLength(1);
  expect(projects[0]!.sessions[0]!.promptCount).toBe(2);
});

test("ignores subagent rollouts and evdnt's own AI calls", async () => {
  writeFileSync(
    rollout('subagent.jsonl'),
    [
      JSON.stringify({
        timestamp: '2026-03-02T15:00:00.000Z',
        type: 'session_meta',
        payload: {
          id: 'sub-1',
          cwd: '/work/bakery-site',
          history_mode: 'paginated',
          source: { subagent: { thread_spawn: { parent_thread_id: 'parent-1' } } },
          thread_source: 'subagent',
        },
      }),
      JSON.stringify({
        timestamp: '2026-03-02T15:00:01.000Z',
        type: 'event_msg',
        payload: { type: 'item_completed', item: { type: 'UserMessage', id: 'su1', content: [{ type: 'text', text: 'Subagent task' }] } },
      }),
    ].join('\n') + '\n',
  );
  writeFileSync(
    rollout('own.jsonl'),
    [
      JSON.stringify({
        timestamp: '2026-03-02T15:00:00.000Z',
        type: 'session_meta',
        payload: { id: 'own-1', cwd: join(home, '.evdnt', 'ai'), history_mode: 'paginated' },
      }),
      JSON.stringify({
        timestamp: '2026-03-02T15:00:01.000Z',
        type: 'event_msg',
        payload: { type: 'item_completed', item: { type: 'UserMessage', id: 'ou1', content: [{ type: 'text', text: 'Summarize' }] } },
      }),
    ].join('\n') + '\n',
  );
  expect((await captureSessions([source()], day1)).projects).toEqual([]);
});

test('counts broken lines, skips stale files, and deduplicates symlinks', async () => {
  const file = rollout('rollout-1.jsonl');
  copyFixture(join(fixtures, 'codex/paginated.jsonl'), file);
  appendFileSync(file, 'not json\nnull\n[1,2]\n');

  const stale = rollout('stale.jsonl');
  copyFixture(join(fixtures, 'codex/legacy.jsonl'), stale);
  const old = new Date('2026-03-01T12:00:00Z');
  utimesSync(stale, old, old);

  symlinkSync(join(home, '.codex'), join(home, '.codex-work'));
  const both = source(['personal', '~/.codex'], ['work', '~/.codex-work']);
  const capture = await captureSessions([both], day1);
  expect(capture.brokenLines).toBe(3);
  expect(capture.projects).toHaveLength(1);
  expect(capture.projects[0]!.sessions).toHaveLength(1);
  expect(capture.projects[0]!.sessions[0]!.account).toBe('personal');
});

test('detect returns only existing Codex folders', async () => {
  mkdirSync(join(home, '.codex', 'sessions'), { recursive: true });
  const both = source(['personal', '~/.codex'], ['work', '~/.codex-work']);
  expect((await both.detect()).map((f) => f.label)).toEqual(['personal']);
});
