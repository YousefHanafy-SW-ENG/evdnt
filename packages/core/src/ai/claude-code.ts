import { execFile, type ChildProcess } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { aiFolder } from '../home';
import { askForJson } from './summarize';
import { AiError, type AiProvider, type AiStatus, type Prompt, type SummaryResult } from './types';

export interface ClaudeCodeOptions {
  /** An alias such as `sonnet` or `opus`, or a full model name. */
  model?: string;
  /** For one call. */
  timeoutMs?: number;
}

/** The fields evdnt uses from `claude -p --output-format json`. */
interface Reply {
  type?: string;
  is_error?: boolean;
  result?: string;
  api_error?: string | null;
  api_error_status?: number | null;
}

/**
 * Set by Claude Code for the programs it starts. They tie a new `claude` to the session around it,
 * so they are removed when evdnt itself runs inside Claude Code.
 */
const SESSION_VARIABLES = [
  'CLAUDECODE',
  'CLAUDE_PID',
  'CLAUDE_EFFORT',
  'AI_AGENT',
  'CLAUDE_CODE_CHILD_NOTES_DIR',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_SSE_PORT',
  'CLAUDE_CODE_STARTER_READS_FOLDER_SETTINGS',
];

const INSTALL =
  'Install Claude Code with: npm install -g @anthropic-ai/claude-code. Then run `claude` and sign in.';
const SIGN_IN = 'Run `claude` and sign in.';

const FLAGS = [
  '--print',
  ...['--output-format', 'json'],
  // No built-in tools, no MCP servers, and no hooks, plugins, skills or CLAUDE.md files.
  ...['--tools', ''],
  '--strict-mcp-config',
  '--safe-mode',
  '--disable-slash-commands',
  '--no-chrome',
  '--no-session-persistence',
];

/** Writes summaries with the user's own Claude Code and plan. */
export class ClaudeCodeProvider implements AiProvider {
  readonly name = 'Claude Code';
  calls = 0;
  readonly #model: string;
  readonly #timeoutMs: number;
  readonly #running = new Set<ChildProcess>();

  constructor({ model = 'sonnet', timeoutMs = 5 * 60_000 }: ClaudeCodeOptions = {}) {
    this.#model = model;
    this.#timeoutMs = timeoutMs;
  }

  summarize<T>(prompt: Prompt<T>, input: string): Promise<SummaryResult<T>> {
    return askForJson((instructions, data) => this.#ask(instructions, data), prompt, input);
  }

  check(): Promise<AiStatus> {
    return new Promise((resolve) => {
      const options = { cwd: homedir(), env: claudeEnv(), timeout: 20_000, windowsHide: true };
      const child = execFile('claude', ['auth', 'status'], options, (error, stdout) => {
        if (error?.code === 'ENOENT') return resolve({ status: 'not_installed', fix: INSTALL });
        let isSignedIn: unknown;
        try {
          isSignedIn = (JSON.parse(stdout) as { loggedIn?: unknown } | null)?.loggedIn;
        } catch {
          // An older version without this command.
        }
        if (isSignedIn === true) return resolve({ status: 'ready' });
        if (isSignedIn === false) return resolve({ status: 'not_signed_in', fix: SIGN_IN });
        resolve({ status: 'unknown', fix: 'Update it with: claude update' });
      });
      child.stdin?.on('error', () => {});
      child.stdin?.end();
    });
  }

  stop(): void {
    for (const child of this.#running) child.kill('SIGKILL');
  }

  async #ask(instructions: string, input: string): Promise<string> {
    this.calls++;
    const cwd = aiFolder();
    await mkdir(cwd, { recursive: true, mode: 0o700 });

    const args = [...FLAGS, '--model', this.#model, '--system-prompt', instructions];
    return new Promise((resolve, reject) => {
      const child = execFile(
        'claude',
        args,
        {
          cwd,
          env: claudeEnv(),
          timeout: this.#timeoutMs,
          killSignal: 'SIGKILL',
          maxBuffer: 64 * 1024 ** 2,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          this.#running.delete(child);
          const reply = parseOutput(stdout);
          if (reply && !reply.is_error && typeof reply.result === 'string') {
            return resolve(reply.result);
          }
          if (error?.code === 'ENOENT') {
            this.calls--;
            return reject(new AiError('not_installed', 'Claude Code is not installed.'));
          }
          if (error?.killed && error.signal === 'SIGKILL') {
            const seconds = Math.round(this.#timeoutMs / 1000);
            const message = `Claude Code did not answer within ${seconds} seconds.`;
            return reject(new AiError('timeout', message));
          }
          reject(toError(reply, stderr));
        },
      );
      this.#running.add(child);
      // If claude stops before reading everything, the callback above reports why.
      child.stdin?.on('error', () => {});
      child.stdin?.end(input);
    });
  }
}

function claudeEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of SESSION_VARIABLES) delete env[name];
  // With this set, Claude Code can bill the key instead of using the person's plan.
  delete env.ANTHROPIC_API_KEY;
  return env;
}

function parseOutput(stdout: string): Reply | undefined {
  try {
    const reply: unknown = JSON.parse(stdout.trim().split('\n').at(-1)!);
    return typeof reply === 'object' && reply !== null ? reply : undefined;
  } catch {
    return undefined;
  }
}

function toError(reply: Reply | undefined, stderr: string): AiError {
  const details = (reply?.result || stderr).trim().split('\n')[0] || 'it stopped without a reason';
  const status = reply?.api_error_status;
  if (
    status === 401 ||
    reply?.api_error === 'no_credential' ||
    /not logged in|run \/login|authentication/i.test(details)
  ) {
    const message = 'Claude Code is not signed in. Run `claude`, sign in, then run evdnt again.';
    return new AiError('not_signed_in', message);
  }
  if (status === 429 || /\b(?:usage|session|weekly|rate) limit|hit your .*limit/i.test(details)) {
    return new AiError('usage_limit', `Claude usage limit reached: ${details}`);
  }
  return new AiError('other', `Claude Code failed: ${details}`);
}
