import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { listMeta, MAIN_AI_MISSING, openDatabase, workItems } from '@evdnt/core';
import { createHome } from '../../core/test/daily-setup';
import { runEvdnt } from '../src/run';
import { codexSession, installFakeAis, type FakeState } from './fake-ai';

let home: ReturnType<typeof createHome>;
let out: string[];
let questions: string[];
const showDashboard = async () => {};

/** Someone at a terminal who gives these answers in turn, or a script without one. */
const user = (answers?: string[]) => ({
  isInteractive: () => answers !== undefined,
  ask: async (question: string) => {
    questions.push(question);
    return answers?.shift();
  },
});
const today = () => new Date().toLocaleDateString('sv');
const yesterday = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toLocaleDateString('sv');
};
const fakes = (tools: Partial<Record<'claude' | 'codex' | 'agy', FakeState>>) => {
  const fake = installFakeAis(home.home, tools);
  vi.stubEnv('PATH', `${fake.bin}:/usr/bin:/bin`);
  return fake;
};
const config = () => JSON.parse(readFileSync(join(home.home, '.evdnt/config.json'), 'utf8'));
const saved = async () => {
  const db = await openDatabase();
  try {
    const items = await db.select().from(workItems);
    const unfinished = await listMeta(db, 'unfinished:');
    return {
      items: items.map((item) => [item.title, item.tool]).sort(),
      unfinished: [...unfinished].map(([key, why]) => [key.split(':').at(-1), why]),
    };
  } finally {
    db.$client.close();
  }
};
/** A Claude Code and a Codex CLI session in the project `shop`, on one day. */
const twoTools = (date = today()) => {
  home.prompt(`claude-${date}`, 'shop', `${date} 09:00`, `Claude work on ${date}`);
  codexSession(home.home, `codex-${date}`, 'shop', `${date}T11:00`, `Codex work on ${date}`);
};

beforeEach(() => {
  home = createHome();
  out = [];
  questions = [];
  vi.spyOn(console, 'log').mockImplementation((line) => void out.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line) => void out.push(String(line)));
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  process.exitCode = undefined;
  home.remove();
});

test('two tools in one project on one day: each AI gets only its own sessions and entries', async () => {
  fakes({ claude: 'ready', codex: 'ready' });
  home.write('.evdnt/config.json', JSON.stringify({ ai: 'claude_code' }));
  twoTools(yesterday());
  twoTools(today());
  await runEvdnt({ yes: true, open: false }, undefined, user(), showDashboard);

  const calls = fake().calls();
  const byTool = (tool: string) => calls.filter((c) => c.tool === tool);
  expect(byTool('claude').filter((c) => c.kind === 'day')).toHaveLength(2);
  expect(byTool('codex').filter((c) => c.kind === 'day')).toHaveLength(2);
  for (const call of byTool('claude')) {
    expect(call.text).not.toContain('Codex work');
    expect(call.text).not.toContain('Codex entry');
  }
  for (const call of byTool('codex')) {
    expect(call.text).not.toContain('Claude work');
    expect(call.text).not.toContain('Claude entry');
  }
  // The second day is compared with the first one, by the same tool only.
  expect(byTool('codex').some((c) => c.kind === 'merge' && c.text.includes('Codex entry'))).toBe(true);
  // evdnt's own calls run from ~/.evdnt/ai.
  expect(new Set(calls.map((c) => c.cwd))).toEqual(new Set([join(home.home, '.evdnt/ai')]));
  expect((await saved()).items).toEqual([
    ['Claude entry', 'claude_code'],
    ['Claude entry', 'claude_code'],
    ['Codex entry', 'codex'],
    ['Codex entry', 'codex'],
  ]);
});

test('a signed-out tool waits with its sessions, says so once, and no other AI writes them', async () => {
  fakes({ claude: 'ready', codex: 'signed_out' });
  home.write('.evdnt/config.json', JSON.stringify({ ai: 'claude_code' }));
  twoTools(yesterday());
  twoTools(today());
  await runEvdnt({ yes: true, open: false }, undefined, user(), showDashboard);

  expect(out.filter((line) => line.includes('Codex CLI stopped'))).toHaveLength(1);
  expect(out.filter((line) => line.includes('[Codex CLI]'))).toEqual([]);
  expect(fake().calls().filter((c) => c.tool === 'codex')).toHaveLength(1);
  for (const call of fake().calls().filter((c) => c.tool === 'claude')) expect(call.text).not.toContain('Codex work');
  const before = await saved();
  expect(before.items).toEqual([
    ['Claude entry', 'claude_code'],
    ['Claude entry', 'claude_code'],
  ]);
  expect(before.unfinished.map(([part]) => part)).toEqual(['codex', 'codex']);

  // Signed in again: only the Codex sessions are written, by Codex.
  const claudeCalls = fake().calls().filter((c) => c.tool === 'claude').length;
  fakes({ claude: 'ready', codex: 'ready' });
  await runEvdnt({ open: false }, undefined, user(), showDashboard);
  expect(fake().calls().filter((c) => c.tool === 'claude').length).toBe(claudeCalls);
  const after = await saved();
  expect(after.items.filter(([, tool]) => tool === 'codex')).toHaveLength(2);
  expect(after.unfinished).toEqual([]);
});

test('only Codex installed: Codex writes its sessions and is the main AI; the Claude Code sessions wait', async () => {
  fakes({ codex: 'ready' });
  twoTools();
  await runEvdnt({ yes: true, open: false }, undefined, user(), showDashboard);

  expect(out).toContain(
    "Secrets are removed, then each tool's own AI reads only its own sessions: Codex CLI sessions by Codex CLI.",
  );
  expect(out.some((line) => line.startsWith('Claude Code is not installed, so its sessions are saved without text'))).toBe(true);
  expect(out).toContain('Reports are written by your main AI, Codex CLI, which gets the entries of all your tools.');
  expect(new Set(fake().calls().map((c) => c.tool))).toEqual(new Set(['codex']));
  expect(fake().calls().every((c) => !c.text.includes('Claude work'))).toBe(true);
  const { items, unfinished } = await saved();
  expect(items).toEqual([['Codex entry', 'codex']]);
  expect(unfinished).toEqual([['claude_code', expect.stringContaining('Claude Code is not installed')]]);
  expect(config().ai).toBeUndefined();
});

test('with several tools it asks once for the main AI, and says which AI reads which sessions', async () => {
  fakes({ claude: 'ready', codex: 'ready' });
  twoTools();
  await runEvdnt({ open: false }, undefined, user(['2', '']), showDashboard);
  expect(questions[0]).toMatch(/^Which is the main AI\?/);
  expect(out).toContain(
    "Secrets are removed, then each tool's own AI reads only its own sessions: Claude Code sessions by Claude Code, Codex CLI sessions by Codex CLI.",
  );
  expect(out).toContain('Reports are written by your main AI, Codex CLI, which gets the entries of all your tools.');
  expect(config().ai).toBe('codex');

  questions = [];
  await runEvdnt({ open: false }, undefined, user(['']), showDashboard);
  expect(questions.filter((q) => q.startsWith('Which is the main AI'))).toEqual([]);
});

test('without a terminal nothing is chosen: the days are written, reports and months wait, and it says why', async () => {
  fakes({ claude: 'ready', codex: 'ready' });
  twoTools();
  await runEvdnt({ yes: true, open: false }, undefined, user(), showDashboard);
  expect(out.some((line) => line.includes(MAIN_AI_MISSING))).toBe(true);
  expect(questions).toEqual([]);
  expect((await saved()).items).toEqual([
    ['Claude entry', 'claude_code'],
    ['Codex entry', 'codex'],
  ]);
  expect(fake().calls().filter((c) => c.kind === 'report' || c.kind === 'commits')).toEqual([]);
  expect(config().ai).toBeUndefined();
});

test('a new tool with an old config.json: asked once, a no is remembered, and without a terminal nothing is added', async () => {
  fakes({ claude: 'ready', codex: 'ready' });
  home.write('.evdnt/machine', 'test-laptop\n');
  const sources = [{ tool: 'claude_code', label: 'personal', path: '~/.claude' }];
  home.write('.evdnt/config.json', JSON.stringify({ sources, ai: 'claude_code' }));
  twoTools();

  await runEvdnt({ days: 1, open: false }, undefined, user(), showDashboard);
  expect(out).toContain(
    '! Codex CLI sessions are in ~/.codex, which your config.json does not list. To add them, run evdnt in a terminal.',
  );
  expect(config().sources).toEqual(sources);

  await runEvdnt({ days: 1, open: false }, undefined, user(['n']), showDashboard);
  expect(questions).toEqual(['Add them to your log? Press Enter for yes, or type n and press Enter. ']);
  expect(config()).toMatchObject({ sources, declinedFolders: ['~/.codex'] });
  await runEvdnt({ days: 1, open: false }, undefined, user(['']), showDashboard);
  expect(questions).toHaveLength(1);
  expect(fake().calls().filter((c) => c.tool === 'codex')).toEqual([]);

  home.write('.evdnt/config.json', JSON.stringify({ sources, ai: 'claude_code' }));
  await runEvdnt({ days: 1, open: false }, undefined, user(['']), showDashboard);
  expect(config().sources).toEqual([...sources, { tool: 'codex', label: 'personal', path: '~/.codex' }]);
  expect((await saved()).items).toContainEqual(['Codex entry', 'codex']);
});

function fake() {
  return installFakeAis(home.home, {});
}
