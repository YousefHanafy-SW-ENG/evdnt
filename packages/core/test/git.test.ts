import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dayWindow, readCommits, repoKeyFromRemote } from '../src/index';

const me = 'me@example.com';
let home: string;
let repo: string;

beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'evdnt-git-')));
  vi.stubEnv('TZ', 'America/New_York');
  // Keep the real git settings of this computer out of the tests.
  vi.stubEnv('HOME', home);
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(home, '.gitconfig'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  writeFileSync(join(home, '.gitconfig'), `[user]\n\tname = Me\n\temail = ${me}\n`);
  repo = join(home, 'shop');
  mkdirSync(repo);
  run('init', '-q', '-b', 'main');
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(home, { recursive: true, force: true });
});

const run = (...args: string[]) => runAt('2026-03-02T17:00:00Z', ...args);

function runAt(date: string, ...args: string[]) {
  const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
  return execFileSync('git', args, { cwd: repo, env, encoding: 'utf8', stdio: 'pipe' }).trim();
}

function commit(message: string, date = '2026-03-02T17:00:00Z', files = { [message]: 'a\n' }) {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), content);
  }
  run('add', '-A');
  runAt(date, 'commit', '-q', '-m', message);
  return run('rev-parse', 'HEAD');
}

const day = () => dayWindow('2026-03-02');
const read = async (folder = repo) => (await readCommits(folder, day()))!;
const messages = async () => (await read()).commits.map((c) => c.message);

test('returns the details of a commit', async () => {
  commit('first', '2026-03-01T17:00:00Z', { 'a.txt': '1\n2\n3\n', 'b.txt': 'b\n' });
  rmSync(join(repo, 'b.txt'));
  const sha = commit('Fix “prices”\n\nLonger text', undefined, {
    'a.txt': '1\n2\nthree\nfour\n',
    'src/ünï.txt': 'x\n',
    'image.bin': '\0\x01',
  });
  expect(await read()).toEqual({
    repoKey: repo,
    commits: [
      {
        sha,
        committedAt: new Date('2026-03-02T17:00:00Z'),
        message: 'Fix “prices”\n\nLonger text',
        filesChanged: 4,
        insertions: 3,
        deletions: 2,
      },
    ],
  });
});

test('days follow the local time zone', async () => {
  commit('late the day before', '2026-03-02T04:59:59Z');
  commit('midnight', '2026-03-02T05:00:00Z');
  commit('last second', '2026-03-03T04:59:59Z');
  commit('next midnight', '2026-03-03T05:00:00Z');
  expect(await messages()).toEqual(['midnight', 'last second']);
});

test('a commit amended later stays on its first day', async () => {
  commit('work');
  runAt('2026-03-09T17:00:00Z', 'commit', '-q', '--amend', '--no-edit');
  expect(await messages()).toEqual(['work']);
});

test('only my commits, matching the whole email', async () => {
  commit('mine');
  for (const email of ['you@example.com', `x${me}`, 'me@exampleXcom']) {
    run('commit', '-q', '--allow-empty', '-m', email, `--author=Someone <${email}>`);
  }
  run('commit', '-q', '--allow-empty', '-m', 'upper', `--author=Me <${me.toUpperCase()}>`);
  expect((await messages()).sort()).toEqual(['mine', 'upper']);
});

test('uses the email set for the repo', async () => {
  commit('personal');
  run('config', 'user.email', 'me@work.example');
  commit('work');
  expect(await messages()).toEqual(['work']);
});

test('also matches extra emails, each commit once', async () => {
  const noreply = '123+me@users.noreply.example.com';
  commit('mine');
  for (const email of [noreply, 'you@example.com', `9${noreply}`]) {
    run('commit', '-q', '--allow-empty', '-m', email, `--author=Me <${email}>`);
  }
  const { commits } = (await readCommits(repo, day(), [` ${noreply.toUpperCase()} `, me, '']))!;
  expect(commits.map((c) => c.message).sort()).toEqual([noreply, 'mine']);
  expect(await messages()).toEqual(['mine']);
});

test('extra emails are enough when git has no email', async () => {
  commit('mine');
  writeFileSync(join(home, '.gitconfig'), '');
  const result = (await readCommits(repo, day(), [me]))!;
  expect(result.commits).toHaveLength(1);
  expect(result.warning).toBeUndefined();
});

test('all local branches, no merges, no sha twice', async () => {
  commit('base', '2026-03-02T15:00:00Z');
  run('checkout', '-q', '-b', 'feature');
  commit('on feature', '2026-03-02T16:00:00Z');
  run('checkout', '-q', 'main');
  commit('on main', '2026-03-02T17:00:00Z');
  run('merge', '-q', '--no-ff', '-m', 'merge', 'feature');
  run('checkout', '-q', '-b', 'unmerged');
  commit('unmerged', '2026-03-02T18:00:00Z');
  run('checkout', '-q', '--detach');
  commit('detached', '2026-03-02T19:00:00Z');
  const { commits } = await read();
  expect(commits.map((c) => c.message)).toEqual([
    'base',
    'on feature',
    'on main',
    'unmerged',
    'detached',
  ]);
  expect(new Set(commits.map((c) => c.sha)).size).toBe(5);
});

test('skips folders that are missing or not in a repo', async () => {
  expect(await readCommits(join(home, 'gone'), day())).toBeUndefined();
  expect(await readCommits(home, day())).toBeUndefined();
  expect(await readCommits(join(home, '.gitconfig'), day())).toBeUndefined();
});

test('an empty repo has no commits', async () => {
  expect(await read()).toEqual({ repoKey: repo, commits: [] });
});

test('says so when git has no email', async () => {
  commit('mine');
  writeFileSync(join(home, '.gitconfig'), '');
  expect(await read()).toMatchObject({ commits: [], warning: expect.stringContaining('user.email') });
});

test('a folder name is never run as a command or read as an option', async () => {
  const folder = join(repo, '--help; touch hacked $(touch hacked)');
  mkdirSync(folder);
  commit('mine');
  expect((await read(folder)).commits).toHaveLength(1);
  expect(readdirSync(home).concat(readdirSync(repo), readdirSync(folder))).not.toContain('hacked');
});

test('ignores a repo set by the environment', async () => {
  commit('mine');
  vi.stubEnv('GIT_DIR', join(home, 'other.git'));
  expect((await read()).commits).toHaveLength(1);
});

test('changes nothing in the repo', async () => {
  commit('mine');
  writeFileSync(join(repo, 'mine'), 'changed\n');
  const snapshot = () =>
    readdirSync(repo, { recursive: true, encoding: 'utf8' })
      .sort()
      .map((path) => {
        const info = statSync(join(repo, path));
        return [path, info.mtimeMs, info.isFile() ? readFileSync(join(repo, path), 'hex') : ''];
      });
  const before = snapshot();
  await read();
  expect(snapshot()).toEqual(before);
});

test('the repo key comes from origin, also in a subfolder', async () => {
  run('remote', 'add', 'backup', 'https://example.com/backup/shop.git');
  expect((await read()).repoKey).toBe('example.com/backup/shop');
  run('remote', 'add', 'origin', ['https://me:', 'pw', '@github.com/Acme/Shop.git'].join(''));
  mkdirSync(join(repo, 'src'));
  expect((await read(join(repo, 'src'))).repoKey).toBe('github.com/acme/shop');
});

test('without a remote, subfolders and worktrees share the key of the repo', async () => {
  commit('mine');
  mkdirSync(join(repo, 'src'));
  run('worktree', 'add', '-q', join(home, 'shop-2'));
  expect((await read(join(repo, 'src'))).repoKey).toBe(repo);
  expect((await read(join(home, 'shop-2'))).repoKey).toBe(repo);
});

test.each([
  'git@github.com:Acme/Shop.git',
  'github.com:acme/shop',
  'git@github.com-work:acme/shop.git',
  'ssh://git@github.com/acme/shop.git',
  'ssh://git@ssh.github.com:443/acme/shop.git',
  'https://github.com/acme/shop',
  'https://github.com/acme/shop.git/',
  'https://GitHub.com/acme/shop.git\n',
  ['https://me', '@github.com/acme/shop.git'].join(''),
  ['https://me:', 'p@ss', '@github.com/acme/shop.git'].join(''),
  'git://github.com/acme/shop.git',
])('one key for every link to a repo: %j', (remote) => {
  expect(repoKeyFromRemote(remote)).toBe('github.com/acme/shop');
});

test('repo keys of other hosts', () => {
  expect(repoKeyFromRemote('ssh://git@git.example.com:2222/a/b/c.git')).toBe('git.example.com/a/b/c');
  expect(repoKeyFromRemote('git@ssh.dev.azure.com:v3/org/app/shop')).toBe('dev.azure.com/org/app/shop');
  expect(repoKeyFromRemote('https://org@dev.azure.com/org/app/_git/shop')).toBe(
    'dev.azure.com/org/app/shop',
  );
  for (const local of ['/srv/git/shop.git', '../shop', 'file:///srv/git/shop.git', '']) {
    expect(repoKeyFromRemote(local)).toBeUndefined();
  }
});
