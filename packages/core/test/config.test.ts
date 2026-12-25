import { chmodSync, existsSync, lstatSync, mkdirSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { addEmail, addFolder, openDatabase, readConfig, runDaily, saveFolders } from '../src/index';
import { findJsonMistake } from '../src/json-mistake';
import { createHome, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
const FILE = '.evdnt/config.json';
const path = () => join(home.home, FILE);
const saved = () => JSON.parse(readFileSync(path(), 'utf8'));
const save = (value: unknown) => home.write(FILE, JSON.stringify(value));

beforeEach(() => {
  home = createHome();
});
afterEach(() => {
  vi.unstubAllEnvs();
  home.remove();
});

describe('reading', () => {
  test('no file gives the defaults', async () => {
    expect(await readConfig()).toMatchObject({
      sources: [{ tool: 'claude_code', label: 'personal', path: '~/.claude' }],
      emails: [],
    });
    expect(existsSync(path())).toBe(false);
  });

  test('environment variables override the file', async () => {
    save({ databaseUrl: 'libsql://a.example', databaseAuthToken: 'one', password: 'p1' });
    expect(await readConfig()).toMatchObject({ databaseUrl: 'libsql://a.example', databaseAuthToken: 'one' });
    vi.stubEnv('DATABASE_AUTH_TOKEN', 'two');
    vi.stubEnv('EVDNT_PASSWORD', 'p2');
    vi.stubEnv('EVDNT_AI', 'claude_code');
    expect(await readConfig()).toMatchObject({ databaseAuthToken: 'two', password: 'p2', ai: 'claude_code' });
    vi.stubEnv('EVDNT_AI', 'codex');
    await expect(readConfig()).rejects.toThrow('EVDNT_AI');
  });

  test('the saved token is not used for another database', async () => {
    save({ databaseUrl: 'libsql://a.example', databaseAuthToken: 'one' });
    vi.stubEnv('DATABASE_URL', 'libsql://b.example');
    const config = await readConfig();
    expect(config.databaseUrl).toBe('libsql://b.example');
    expect(config.databaseAuthToken).toBeUndefined();
  });

  test('a broken file is named with the place, but not quoted', async () => {
    const content = '{\n  "databaseAuthToken": "hush-hush"\n  "emails": []\n}';
    home.write(FILE, content);
    const error = await readConfig().catch((e: Error) => e.message);
    expect(error).toContain(`${path()} is not valid JSON. Fix line 3, column 3: expected a comma or }.`);
    expect(error).not.toContain('hush');
    await expect(addEmail('a@example.com')).rejects.toThrow('line 3');
    await expect(saveFolders([{ label: 'x', path: '/x' }])).rejects.toThrow('line 3');
    expect(readFileSync(path(), 'utf8')).toBe(content);
  });

  test('a wrong value is named with its field, and the file stays', async () => {
    save({ sources: [{ tool: 'claude_code', label: 'x' }] });
    await expect(addEmail('a@example.com')).rejects.toThrow(/sources\[0\]\.path/);
    expect(saved()).toEqual({ sources: [{ tool: 'claude_code', label: 'x' }] });
  });
});

test.each([
  ['', 'line 1, column 1: expected a value'],
  ['{"a": [1, 2,]}', 'line 1, column 13: expected a value'],
  ['{"a": 1,}', 'column 9: expected a name'],
  ["{'a': 1}", 'column 2: expected a name'],
  ['{"a" 1}', 'column 6: expected a colon'],
  ['{"a": 1} x', 'column 10: expected the end'],
  ['{"a": 1', 'column 8: expected a comma or }'],
])('findJsonMistake: %s', (text, message) => {
  expect(() => JSON.parse(text)).toThrow();
  expect(findJsonMistake(text)).toContain(message);
});

test('findJsonMistake accepts valid JSON', () => {
  const text = JSON.stringify({ a: [1, -2.5e3, true, null, {}, []], 'b"\\\n': 'ü' }, null, 2);
  expect(findJsonMistake(text)).toBeUndefined();
});

describe('writing', () => {
  test('email: keeps unknown fields, and twice changes nothing', async () => {
    save({ future: { a: 1 }, emails: ['one@example.com'] });
    chmodSync(path(), 0o644);
    expect(await addEmail('1+me@users.noreply.github.com')).toBe(true);
    expect(saved()).toEqual({
      future: { a: 1 },
      emails: ['one@example.com', '1+me@users.noreply.github.com'],
    });
    if (process.platform !== 'win32') expect(statSync(path()).mode & 0o777).toBe(0o600);
    const before = statSync(path()).ino;
    expect(await addEmail('1+ME@users.noreply.github.com')).toBe(false);
    expect(statSync(path()).ino).toBe(before);
    await expect(addEmail('not an email')).rejects.toThrow('not an email address');
  });

  test('a linked config.json stays a link', async () => {
    home.write('dotfiles/evdnt.json', '{}');
    mkdirSync(join(home.home, '.evdnt'));
    symlinkSync(join(home.home, 'dotfiles/evdnt.json'), path());
    await addEmail('a@example.com');
    expect(lstatSync(path()).isSymbolicLink()).toBe(true);
    expect(saved()).toEqual({ emails: ['a@example.com'] });
  });

  test('folder: keeps the default one, and twice changes nothing', async () => {
    home.write('.claude/projects/p/x.jsonl', '');
    home.write('.claude-work/projects/p/x.jsonl', '');
    const work = join(home.home, '.claude-work');
    expect(await addFolder(`${work}/`, 'work')).toBe('added');
    const sources = [
      { tool: 'claude_code', label: 'personal', path: '~/.claude' },
      { tool: 'claude_code', label: 'work', path: '~/.claude-work' },
    ];
    expect(saved()).toEqual({ sources });
    expect(await addFolder('~/.claude-work', 'work')).toBe('unchanged');
    symlinkSync(work, join(home.home, 'link'));
    expect(await addFolder('~/link', 'work')).toBe('unchanged');
    expect(await addFolder('~/.claude', 'personal')).toBe('unchanged');
    expect(saved()).toEqual({ sources });
    expect(await addFolder('~/.claude-work', 'client')).toBe('relabeled');
    expect(saved().sources[1].label).toBe('client');
  });

  test('folder: explains a wrong one', async () => {
    home.write('.claude-work/projects/p/x.jsonl', '');
    await expect(addFolder('~/nope', 'x')).rejects.toThrow('There is no folder');
    await expect(addFolder('~/.claude-work/projects', 'work')).rejects.toThrow(
      'evdnt folder ~/.claude-work work',
    );
    await expect(addFolder('~/.claude-work', ' ')).rejects.toThrow('label');
    expect(existsSync(path())).toBe(false);
  });
});

test('EVDNT_HOME moves everything but the folder of the AI calls', async () => {
  const now = new Date();
  const at = `${now.toLocaleDateString('sv')} 00:00`;
  home.prompt('mine', 'shop', at, 'hello');
  home.prompt('own', '.evdnt/ai', at, 'Summarize');
  vi.stubEnv('EVDNT_HOME', '~/trial');
  await addEmail('a@example.com');
  const ai = mockAi();
  await runDaily({ provider: ai });
  expect(ai.dayInputs).toHaveLength(1);
  expect(ai.dayInputs[0]).not.toContain('Summarize');
  for (const name of ['config.json', 'machine', 'evdnt.db']) {
    expect(existsSync(join(home.home, 'trial', name))).toBe(true);
  }
  expect(existsSync(join(home.home, '.evdnt'))).toBe(false);
});

test('a database URL in config.json is used', async () => {
  save({ databaseUrl: 'file:~/other/log.db' });
  await runDaily({ provider: mockAi() });
  expect(existsSync(join(home.home, 'other/log.db'))).toBe(true);
  expect(existsSync(join(home.home, '.evdnt/evdnt.db'))).toBe(false);
  (await openDatabase({ url: 'file:~/other/log.db' })).$client.close();
});
