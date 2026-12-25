import { chmodSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { runDaily, runDoctor, type Check } from '../src/index';
import { createHome, fail, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let server: Server | undefined;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-10T18:00'));
  home = createHome();
  ai = mockAi();
  home.prompt('a', 'shop', '2026-03-10 10:00', 'work');
});
afterEach(() => {
  server?.close();
  server = undefined;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

const config = (value: unknown) => {
  home.write('.evdnt/config.json', JSON.stringify(value));
  chmodSync(join(home.home, '.evdnt/config.json'), 0o600);
};
const doctor = (options = {}) => runDoctor({ provider: ai, ...options });
const bad = (checks: Check[]) =>
  checks.filter((c) => c.status !== 'ok').map((c) => `${c.status} ${c.name}: ${c.text} ${c.fix ?? ''}`);
const only = async (name: string, options = {}) => {
  const [check] = (await doctor(options)).filter((c) => c.name === name);
  return `${check!.status}: ${check!.text} ${check!.fix ?? ''}`;
};

test('all is well after a run, and no AI call is made', async () => {
  await runDaily({ provider: ai });
  const calls = ai.calls;
  const checks = await doctor();
  expect(bad(checks)).toEqual([]);
  expect(checks.map((c) => c.name)).toEqual([
    'Node.js',
    'Config',
    'Database',
    'Sessions',
    'AI',
    'Git email',
    'Unfinished days',
    'Last run',
  ]);
  expect(ai.calls).toBe(calls);
});

test('changes nothing before the first run', async () => {
  const before = readdirSync(home.home);
  expect(bad(await doctor())).toEqual(['warning Last run: evdnt has not run yet. Run: evdnt']);
  expect(readdirSync(home.home)).toEqual(before);
});

test('an old Node.js', async () => {
  expect(await only('Node.js', { nodeVersion: '22.11.0' })).toMatch(/^problem: .*22\.12.*nodejs\.org/);
  expect(await only('Node.js', { nodeVersion: '23.0.0' })).toMatch(/^ok/);
});

describe('config', () => {
  test('broken: the checks that need it are skipped', async () => {
    home.write('.evdnt/config.json', '{"password": "hush" ');
    const lines = bad(await doctor());
    expect(lines[0]).toMatch(/^problem Config: .*config\.json is not valid JSON\. Fix line 1/);
    expect(lines.slice(1).every((l) => l.startsWith('skipped'))).toBe(true);
    expect(lines.join()).not.toContain('hush');
  });

  test.skipIf(process.platform === 'win32')('readable by others', async () => {
    config({});
    chmodSync(join(home.home, '.evdnt/config.json'), 0o644);
    expect(await only('Config')).toContain('Run: chmod 600 ~/.evdnt/config.json');
  });
});

describe('database', () => {
  test('damaged', async () => {
    home.write('.evdnt/evdnt.db', 'not a database, '.repeat(100));
    expect(await only('Database')).toMatch(/^problem: .* is damaged\. .*mv ~\/\.evdnt\/evdnt\.db /);
  });

  async function serve(status: number | undefined) {
    server = createServer((_, response) => {
      if (status) response.writeHead(status).end('no');
    });
    await new Promise<void>((done) => server!.listen(0, '127.0.0.1', done));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  test('a refused token is not printed', async () => {
    config({ databaseUrl: await serve(401), databaseAuthToken: 'hush-hush' });
    const checks = await doctor();
    expect(bad(checks)[0]).toMatch(/^problem Database: .*refused the token.*databaseAuthToken/);
    expect(JSON.stringify(checks)).not.toContain('hush');
  });

  test('no answer', async () => {
    config({ databaseUrl: await serve(undefined) });
    expect(await only('Database', { timeoutMs: 100 })).toMatch(/^problem: .*does not answer/);
    vi.stubEnv('DATABASE_URL', 'http://127.0.0.1:1');
    expect(await only('Database')).toMatch(/^problem: .*does not answer.*in the environment/);
  });

  test('an invalid URL', async () => {
    config({ databaseUrl: 'nonsense://x?authToken=hush' });
    const line = await only('Database');
    expect(line).toMatch(/^problem: .*not valid/);
    expect(line).not.toContain('hush');
  });
});

test('session folders', async () => {
  home.write('.claude-work/projects/p/x.jsonl', '');
  vi.stubEnv('CLAUDE_CONFIG_DIR', join(home.home, '.claude-work'));
  config({
    sources: [
      { tool: 'claude_code', label: 'personal', path: '~/.claude' },
      { tool: 'claude_code', label: 'old', path: '~/gone' },
      { tool: 'codex', label: 'codex', path: '~/.codex' },
    ],
  });
  expect(bad(await doctor()).filter((l) => l.includes('Sessions'))).toEqual([
    expect.stringMatching(/^problem Sessions: old: no Claude Code sessions in ~\/gone/),
    expect.stringMatching(/^warning Sessions: codex: evdnt cannot read codex yet/),
    expect.stringMatching(/Run: evdnt folder ~\/\.claude-work work$/),
  ]);
});

test('AI', async () => {
  ai.status = { status: 'not_installed', fix: 'Install it.' };
  expect(await only('AI')).toBe('problem: mock is not installed, so evdnt saves stats only. Install it.');
  ai.status = { status: 'not_signed_in', fix: 'Sign in.' };
  expect(await only('AI')).toBe('problem: mock is not signed in. Sign in.');
});

describe('git email', () => {
  test('missing', async () => {
    home.write('.gitconfig', '[user]\n\tname = Me\n');
    expect(await only('Git email')).toMatch(/^problem: .*git config --global user\.email/);
    config({ emails: ['me@example.com'] });
    expect(await only('Git email')).toMatch(/^ok/);
  });

  test('set in the repo only', async () => {
    home.write('.gitconfig', '');
    home.git('shop', '2026-03-10 09:00', 'init', '-q');
    home.git('shop', '2026-03-10 09:00', 'config', 'user.email', 'me@work.example');
    expect(await only('Git email')).toMatch(/^ok/);
  });

  test('a recent commit with my name and another email', async () => {
    home.git('shop', '2026-03-10 09:00', 'init', '-q');
    const author = '--author=Me <1+me@users.noreply.github.com>';
    home.git('shop', '2026-03-10 09:00', 'commit', '-q', '--allow-empty', '-m', 'x', author);
    expect(bad(await doctor()).join()).toContain('evdnt email 1+me@users.noreply.github.com');
    config({ emails: ['1+me@users.noreply.github.com'] });
    expect(bad(await doctor()).join()).not.toContain('evdnt email');
  });
});

test('unfinished days', async () => {
  ai.onDay = () => fail('timeout', 'Too slow');
  await runDaily({ provider: ai });
  expect(await only('Unfinished days')).toBe(
    'warning: 1 project day without a summary (2026-03-10). Reason: Too slow To try again, run: evdnt',
  );
});

test('a last run more than 20 days ago', async () => {
  await runDaily({ provider: ai });
  vi.setSystemTime(new Date('2026-03-30T18:00'));
  expect(await only('Last run')).toMatch(/^ok: 2026-03-10 \(20 days ago\)/);
  vi.setSystemTime(new Date('2026-03-31T18:00'));
  expect(await only('Last run')).toMatch(/^warning: .*21 days ago.*deletes sessions.*run: evdnt$/);
});

test('does not create the folder of the AI calls', async () => {
  mkdirSync(join(home.home, 'x'));
  await doctor();
  expect(existsSync(join(home.home, '.evdnt'))).toBe(false);
});
