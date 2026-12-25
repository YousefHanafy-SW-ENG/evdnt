import { execFile } from 'node:child_process';

export class GitError extends Error {
  readonly stderr: string;

  constructor(message: string, stderr = '') {
    super(message);
    this.name = 'GitError';
    this.stderr = stderr;
  }
}

/** Settings that would point git at another repo, such as when evdnt is started from a git hook. */
const REPO_VARIABLES = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_COMMON_DIR',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_NAMESPACE',
  'GIT_PREFIX',
];

/**
 * Runs a read-only git command in a folder, without a shell. Git may not take locks, ask for a
 * password, or download missing objects into a partial clone.
 */
export function git(folder: string, args: string[]): Promise<string> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    LC_ALL: 'C',
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    GIT_NO_LAZY_FETCH: '1',
  };
  for (const name of REPO_VARIABLES) delete env[name];

  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['--no-pager', '-c', 'core.fsmonitor=false', '-C', folder, ...args],
      { env, maxBuffer: 1024 ** 3, windowsHide: true },
      (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        if (error.code === 'ENOENT') return reject(new GitError('git is not installed.'));
        const reason = stderr.trim().split('\n')[0] || `git ${args[0]} failed`;
        reject(new GitError(`Could not read git in ${folder}: ${reason}`, stderr));
      },
    );
  });
}
