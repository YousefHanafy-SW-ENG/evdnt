import {
  appendFileSync,
  cpSync,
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
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { captureSessions, ClaudeCodeSource, dayWindow, localDate } from '../src/index';

/**
 * Writes a new file rather than copying: on macOS a copy keeps the fixture's creation time, and
 * sessions are ordered by it, so a fresh clone would give every fixture the same time.
 */
const copyFixture = (from: string, to: string) => writeFileSync(to, readFileSync(from));

const fixtures = fileURLToPath(new URL('./fixtures/claude-code', import.meta.url));
const day1 = dayWindowIn('2026-03-02');
const day2 = dayWindowIn('2026-03-03');

let home: string;

function dayWindowIn(date: string) {
  process.env.TZ = 'America/New_York';
  return dayWindow(date);
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'evdnt-capture-'));
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('TZ', 'America/New_York');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

function transcript(name: string, folder = '.claude', project = '-work-bakery-site') {
  const path = join(home, folder, 'projects', project, `${name}.jsonl`);
  mkdirSync(dirname(path), { recursive: true });
  return path;
}

function addFixture(name: string, folder?: string) {
  const path = transcript(name, folder);
  copyFixture(join(fixtures, `${name}.jsonl`), path);
  return path;
}

const prompt = (uuid: string, timestamp: string, content: string, extra = {}) =>
  `${JSON.stringify({ type: 'user', uuid, timestamp, cwd: '/work/bakery-site', message: { role: 'user', content }, ...extra })}\n`;

const source = (...folders: [label: string, path: string][]) =>
  new ClaudeCodeSource(
    (folders.length > 0 ? folders : [['personal', '~/.claude'] as const]).map(([label, path]) => ({
      label,
      path,
    })),
  );

async function only(window = day1, from = source()) {
  const { projects } = await captureSessions([from], window);
  expect(projects.flatMap((p) => p.sessions)).toHaveLength(1);
  return projects[0]!.sessions[0]!;
}

test('keeps only prompts, replies, commands and files touched, in order', async () => {
  addFixture('orders');
  const { extract } = await only();
  expect(extract.text).toBe(
    [
      'User: Add an order form to the bakery page',
      'Claude: I will add the form.',
      "$ cat > notes.txt <<'EOF' …\nnpm test",
      'User: Make the button green',
      'User: /review check the prices too',
      '$ git status',
      'User: Also add a phone field',
      'User: Late night fix\u2028for the footer',
      'Files touched:\n- notes.txt\n- src/order.html',
    ].join('\n\n'),
  );
  expect(extract.filesTouched).toEqual(['notes.txt', 'src/order.html']);
});

test('returns the session details, limited to the day', async () => {
  addFixture('orders');
  const session = await only();
  expect(session).toMatchObject({
    source: 'claude_code',
    externalId: 'orders',
    account: 'personal',
    cwd: '/work/bakery-site',
    promptCount: 5,
    startedAt: new Date('2026-03-02T15:00:00.000Z'),
    endedAt: new Date('2026-03-03T04:30:00.000Z'),
  });
  expect(session.rawBytes).toBeGreaterThan(session.extract.text.length);
});

test('a session over two days gives each day only its own messages, in local time', async () => {
  addFixture('orders');
  const next = await only(day2);
  expect(next.promptCount).toBe(1);
  expect(next.extract.text).toBe(
    'User: Next day: add opening hours\n\nClaude: Opening hours added.',
  );
  expect((await captureSessions([source()], dayWindow('2026-03-04'))).projects).toEqual([]);
});

test('a resumed session does not repeat messages of the original', async () => {
  addFixture('orders');
  await new Promise((resolve) => setTimeout(resolve, 10));
  addFixture('orders-resumed');
  const { projects } = await captureSessions([source()], day2);
  expect(projects).toHaveLength(1);
  expect(projects[0]!.sessions.map((s) => [s.externalId, s.promptCount])).toEqual([
    ['orders', 1],
    ['orders-resumed', 1],
  ]);
  expect(projects[0]!.sessions[1]!.extract.text).toBe(
    'User: Add a map to the contact page\n\nClaude: Map added.',
  );
});

test('a symlinked folder does not return a session twice', async () => {
  addFixture('orders');
  symlinkSync(join(home, '.claude'), join(home, '.claude-work'));
  const both = source(['personal', '~/.claude'], ['work', '~/.claude-work']);
  expect(await only(day1, both)).toMatchObject({ account: 'personal', promptCount: 5 });
});

test('a session copied into two folders is merged into one', async () => {
  addFixture('orders');
  cpSync(join(home, '.claude'), join(home, '.claude-work'), { recursive: true });
  appendFileSync(
    transcript('orders', '.claude-work'),
    prompt('new', '2026-03-03T17:00:00.000Z', 'Only in the copy'),
  );
  const both = source(['personal', '~/.claude'], ['work', '~/.claude-work']);
  expect(await only(day2, both)).toMatchObject({ account: 'personal', promptCount: 2 });
});

test('each folder gives its own label', async () => {
  addFixture('orders');
  writeFileSync(
    transcript('menu', '.claude-work'),
    prompt('m1', '2026-03-02T18:00:00.000Z', 'Update the menu'),
  );
  const both = source(['personal', '~/.claude'], ['work', '~/.claude-work']);
  const { projects } = await captureSessions([both], day1);
  expect(projects.flatMap((p) => p.sessions.map((s) => [s.externalId, s.account]))).toEqual([
    ['orders', 'personal'],
    ['menu', 'work'],
  ]);
});

test('sessions are grouped by the folder they started in', async () => {
  addFixture('orders');
  writeFileSync(
    transcript('menu', '.claude', '-work-menu-app'),
    prompt('m1', '2026-03-02T18:00:00.000Z', 'Update the menu', { cwd: '/work/menu-app' }),
  );
  const { projects } = await captureSessions([source()], day1);
  expect(projects.map((p) => p.cwd)).toEqual(['/work/bakery-site', '/work/menu-app']);
});

test('a known session comes back when it has new messages', async () => {
  const path = addFixture('orders');
  const from = source();
  expect((await only(day2, from)).promptCount).toBe(1);
  appendFileSync(path, prompt('new', '2026-03-03T18:00:00.000Z', 'One more thing'));
  expect((await only(day2, from)).promptCount).toBe(2);
});

test("evdnt's own AI calls are ignored", async () => {
  writeFileSync(
    transcript('own'),
    prompt('o1', '2026-03-02T18:00:00.000Z', 'Summarize', { cwd: join(home, '.evdnt', 'ai') }),
  );
  expect((await captureSessions([source()], day1)).projects).toEqual([]);
});

test('subagent transcripts are not read', async () => {
  const path = join(dirname(transcript('x')), 'orders', 'subagents', 'agent-1.jsonl');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, prompt('s1', '2026-03-02T18:00:00.000Z', 'Subagent'));
  expect((await captureSessions([source()], day1)).projects).toEqual([]);
});

test('files not modified since the window started are skipped unread', async () => {
  const path = addFixture('orders');
  const before = new Date('2026-03-01T12:00:00Z');
  utimesSync(path, before, before);
  expect(await captureSessions([source()], day1)).toEqual({
    projects: [],
    brokenLines: 0,
    unreadable: [],
  });
});

test('broken lines are counted and skipped', async () => {
  const path = addFixture('orders');
  appendFileSync(path, 'null\n[1,2\n{"type":"user","message":{"content":7}}\n\n{"type":"us');
  const { projects, brokenLines } = await captureSessions([source()], day1);
  expect(brokenLines).toBe(4);
  expect(projects[0]!.sessions[0]!.promptCount).toBe(5);
});

test('detect returns only the folders that exist', async () => {
  addFixture('orders');
  const both = source(['personal', '~/.claude'], ['work', '~/.claude-work']);
  expect((await both.detect()).map((f) => f.label)).toEqual(['personal']);
  expect(await captureSessions([both], day1)).toMatchObject({ unreadable: [] });
});

test('days follow local midnight, also when the clocks change', () => {
  const hours = ({ start, end }: { start: Date; end: Date }) => (+end - +start) / 3_600_000;
  expect(day1.start.toISOString()).toBe('2026-03-02T05:00:00.000Z');
  expect(hours(day1)).toBe(24);
  expect(hours(dayWindow('2026-03-08'))).toBe(23);
  expect(localDate(new Date('2026-03-03T04:30:00.000Z'))).toBe('2026-03-02');
});

test('a source that fails is reported and does not stop the others', async () => {
  addFixture('orders');
  const broken = source();
  broken.listSessions = () => Promise.reject(new Error('broken'));
  const capture = await captureSessions([broken, source()], day1);
  expect(capture.unreadable).toEqual(['all claude_code sessions']);
  expect(capture.projects).toHaveLength(1);
});
