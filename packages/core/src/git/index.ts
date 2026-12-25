import { realpath, stat } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import type { TimeWindow } from '../capture/types';
import { repoKeyFromRemote } from './repo-key';
import { git, GitError } from './run';

export { repoKeyFromRemote } from './repo-key';
export { GitError } from './run';

export interface Commit {
  sha: string;
  /** When the work was committed first; amending or rebasing later does not move it. */
  committedAt: Date;
  /** The full message. Not redacted yet. */
  message: string;
  filesChanged: number;
  insertions: number;
  deletions: number;
}

export interface RepoCommits {
  /** From the remote, such as `github.com/acme/shop`, or the repo's folder if there is none. */
  repoKey: string;
  /** The user's own commits in the window, oldest first. */
  commits: Commit[];
  /** Why the commits could not be read, for the user. */
  warning?: string;
}

export interface Repo {
  /** See `RepoCommits.repoKey`. */
  key: string;
  /** The repo's own folder. All its worktrees share it, but another copy has another one. */
  root: string;
}

export const findRepoKey = async (folder: string) => (await findRepo(folder))?.key;

/**
 * The repo a folder is in. Returns undefined if the folder is missing or not in a git
 * repo; throws a GitError if git itself does not work.
 */
export async function findRepo(folder: string): Promise<Repo | undefined> {
  const isFolder = await stat(folder).then(
    (s) => s.isDirectory(),
    () => false,
  );
  if (!isFolder) return undefined;

  let gitDir: string;
  try {
    // Shared by all worktrees of a repo, so they get the same key.
    gitDir = stripNewline(await git(folder, ['rev-parse', '--git-common-dir']));
  } catch (error) {
    if (error instanceof GitError && /not a git repository/i.test(error.stderr)) return undefined;
    throw error;
  }

  const root = await folderKey(resolve(folder, gitDir));
  return { key: (await remoteKey(folder)) ?? root, root };
}

/**
 * The user's commits in a folder's repo, on every local branch, without merges. The user is git's
 * `user.email` plus `extraEmails`, such as GitHub's private noreply address. Returns undefined and
 * throws like `findRepoKey`.
 */
export async function readCommits(
  folder: string,
  window: TimeWindow,
  extraEmails: string[] = [],
): Promise<RepoCommits | undefined> {
  const repoKey = await findRepoKey(folder);
  if (!repoKey) return undefined;
  const ownEmail = await userEmail(folder);
  const emails = new Set(
    [ownEmail, ...extraEmails].map((e) => e.trim().toLowerCase()).filter(Boolean),
  );
  if (emails.size === 0) {
    const warning = `No commits read in ${folder}: git has no user.email. Set it with: git config --global user.email <your email>`;
    return { repoKey, commits: [], warning };
  }
  try {
    return { repoKey, commits: await log(folder, emails, window) };
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    return { repoKey, commits: [], warning: error.message };
  }
}

/** Every commit in a folder's repo since then, by anyone and also only on the remote. Not redacted. */
export async function readHistory(
  folder: string,
  since: Date,
): Promise<Pick<Commit, 'sha' | 'committedAt' | 'message'>[]> {
  const head = await optional(folder, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  const output = await git(folder, [
    ...['log', '--all', ...(head ? ['HEAD'] : []), '--no-show-signature', '--no-color', '--encoding=UTF-8'],
    ...[`--since=${since.toISOString()}`, '--format=%x00%H%x00%at%x00%B', '--'],
  ]);
  const fields = output.split('\0').slice(1);
  return Array.from({ length: fields.length / 3 }, (_, i) => ({
    sha: fields[i * 3]!,
    committedAt: new Date(Number(fields[i * 3 + 1]) * 1000),
    message: fields[i * 3 + 2]!.trim(),
  }));
}

/** Git's `user.email` in a folder, or an empty string. */
export async function userEmail(folder: string): Promise<string> {
  return (await optional(folder, ['config', '--get', 'user.email'])).trim();
}

/**
 * Emails of commits in the window that have the user's git name, but are not `user.email` or one of
 * `extraEmails`. A colleague can have the same name, so these are only for asking the user.
 */
export async function findUnlistedEmails(
  folder: string,
  window: TimeWindow,
  extraEmails: string[] = [],
): Promise<string[]> {
  const name = (await optional(folder, ['config', '--get', 'user.name'])).trim().toLowerCase();
  if (!name) return [];
  const listed = [await userEmail(folder), ...extraEmails].map((e) => e.trim().toLowerCase());
  const head = await optional(folder, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  const output = await optional(folder, [
    ...['log', '--branches', ...(head ? ['HEAD'] : []), '--no-merges', '--no-use-mailmap'],
    ...['--no-show-signature', '--no-color', '--encoding=UTF-8'],
    ...[`--since=${window.start.toISOString()}`, '--format=%at%x00%ae%x00%an', '--'],
  ]);
  const found = new Map<string, string>();
  for (const line of output.split('\n')) {
    const [seconds, email = '', author = ''] = line.split('\0');
    const at = new Date(Number(seconds) * 1000);
    if (author.trim().toLowerCase() !== name || !(at >= window.start && at < window.end)) continue;
    // Anyone can put anything in a commit, and this ends up in a command to paste into a shell.
    if (!/^\w[\w.+%-]*@[\w.-]+$/.test(email) || listed.includes(email.toLowerCase())) continue;
    found.set(email.toLowerCase(), email);
  }
  return [...found.values()];
}

/** What to tell the user about an email from `findUnlistedEmails`, and what to do about it. */
export function unlistedEmailHint(email: string): [text: string, fix: string] {
  return [
    `recent commits with your name use ${email}, which evdnt does not count as yours.`,
    `If it is yours, run: evdnt email ${email}`,
  ];
}

async function remoteKey(folder: string): Promise<string | undefined> {
  const remotes = (await optional(folder, ['remote'])).split('\n').filter(Boolean);
  const name = remotes.includes('origin') ? 'origin' : remotes[0];
  if (!name) return undefined;
  return repoKeyFromRemote(await optional(folder, ['remote', 'get-url', '--', name]));
}

async function folderKey(gitDir: string): Promise<string> {
  const path = await realpath(gitDir);
  return basename(path) === '.git' ? dirname(path) : path;
}

async function log(folder: string, emails: Set<string>, window: TimeWindow): Promise<Commit[]> {
  // HEAD adds the commits of a checkout that is not on a branch. An empty repo has no HEAD.
  const head = await optional(folder, ['rev-parse', '--verify', '--quiet', 'HEAD']);
  const output = await git(folder, [
    ...['-c', 'log.showRoot=true', '-c', 'diff.relative=false'],
    'log',
    '--branches',
    ...(head ? ['HEAD'] : []),
    '--no-merges',
    // A commit is never older than its first version, so this drops nothing that is in the window.
    `--since=${window.start.toISOString()}`,
    // Git returns commits that match any of the authors.
    ...[...emails].map((email) => `--author=<${email}>`),
    ...['--regexp-ignore-case', '--fixed-strings', '--no-use-mailmap'],
    ...['--no-show-signature', '--no-ext-diff', '--no-textconv', '--no-color'],
    ...['--encoding=UTF-8', '--find-renames', '--numstat'],
    '--format=%x00%H%x00%at%x00%ae%x00%B%x00',
    '--',
  ]);

  const commits = new Map<string, Commit>();
  const fields = output.split('\0').slice(1);
  for (let i = 0; i + 4 < fields.length; i += 5) {
    const [sha, seconds, author, message, stats] = fields.slice(i, i + 5) as [
      string,
      string,
      string,
      string,
      string,
    ];
    const committedAt = new Date(Number(seconds) * 1000);
    if (!emails.has(author.toLowerCase())) continue;
    if (committedAt < window.start || committedAt >= window.end) continue;
    commits.set(sha, { sha, committedAt, message: message.trim(), ...sum(stats) });
  }
  return [...commits.values()].sort((a, b) => a.committedAt.getTime() - b.committedAt.getTime());
}

/** Adds up `insertions<TAB>deletions<TAB>path` lines. Binary files have `-` for both numbers. */
function sum(stats: string) {
  const total = { filesChanged: 0, insertions: 0, deletions: 0 };
  for (const line of stats.split('\n')) {
    const match = /^(\d+|-)\t(\d+|-)\t/.exec(line);
    if (!match) continue;
    total.filesChanged++;
    total.insertions += Number(match[1]) || 0;
    total.deletions += Number(match[2]) || 0;
  }
  return total;
}

/** For questions where a failure only means "not set". */
function optional(folder: string, args: string[]): Promise<string> {
  return git(folder, args).catch(() => '');
}

function stripNewline(text: string): string {
  return text.replace(/\r?\n$/, '');
}
