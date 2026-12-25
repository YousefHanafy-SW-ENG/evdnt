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

/**
 * The key of the repo a folder is in. Returns undefined if the folder is missing or not in a git
 * repo; throws a GitError if git itself does not work.
 */
export async function findRepoKey(folder: string): Promise<string | undefined> {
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

  return (await remoteKey(folder)) ?? (await folderKey(resolve(folder, gitDir)));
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
  const ownEmail = await optional(folder, ['config', '--get', 'user.email']);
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
