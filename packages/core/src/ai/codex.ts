import { execFile, type ChildProcess } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { aiFolder } from '../home';
import { redact } from '../redact/index';
import { askForJson } from './summarize';
import { AiError, type AiProvider, type AiStatus, type Prompt, type SummaryResult } from './types';

export interface CodexOptions {
  /** A Codex model name, such as `gpt-5.4` or `o4-mini`. Defaults to Codex CLI's own default. */
  model?: string;
  /** For one call. */
  timeoutMs?: number;
}

interface CodexEvent {
  type?: string;
  message?: unknown;
  error?: { message?: unknown } | null;
  item?: {
    type?: string;
    text?: unknown;
    phase?: string;
  };
}

/** Session variables set by Codex when it starts child commands. */
const SESSION_VARIABLES = [
  'CODEX_THREAD_ID',
  'CODEX_SESSION_ID',
  'CODEX_SANDBOX',
  'CODEX_CI',
  'AI_AGENT',
];

const INSTALL = 'Install Codex CLI with: npm install -g @openai/codex. Then run `codex login`.';
const SIGN_IN = 'Run `codex login` and sign in.';
const SIGN_IN_PLAN = 'Run `codex login` with your ChatGPT account (evdnt does not bill API keys).';

const FLAGS = [
  'exec',
  '--ephemeral',
  '--ignore-user-config',
  '--ignore-rules',
  '--no-read-memories',
  '--no-subagents',
  '--web-search',
  'disabled',
  // Disable built-in agent tools so untrusted transcript text cannot trigger reads or commands.
  '--disable',
  'shell_tool',
  '--disable',
  'unified_exec',
  '--disable',
  'view_image',
  '--disable',
  'browser_use',
  '--disable',
  'computer_use',
  '--disable',
  'apps',
  '--disable',
  'sleep_tool',
  '--skip-git-repo-check',
  '--sandbox',
  'read-only',
  '--json',
];

const MAX_DIAGNOSTIC_LENGTH = 300;

/** Writes summaries with the user's own Codex CLI and plan. */
export class CodexProvider implements AiProvider {
  readonly name = 'Codex CLI';
  calls = 0;
  readonly #model?: string;
  readonly #timeoutMs: number;
  readonly #running = new Set<ChildProcess>();

  constructor({ model, timeoutMs = 5 * 60_000 }: CodexOptions = {}) {
    this.#model = model;
    this.#timeoutMs = timeoutMs;
  }

  summarize<T>(prompt: Prompt<T>, input: string): Promise<SummaryResult<T>> {
    return askForJson((instructions, data) => this.#ask(instructions, data), prompt, input);
  }

  check(): Promise<AiStatus> {
    return new Promise((resolve) => {
      const options = { cwd: homedir(), env: codexEnv(), timeout: 20_000, windowsHide: true };
      const child = execFile('codex', ['login', 'status'], options, (error, stdout, stderr) => {
        if (error?.code === 'ENOENT') return resolve({ status: 'not_installed', fix: INSTALL });
        const output = `${stdout}\n${stderr}`.trim();
        if (/not logged in|not signed in|no credentials/i.test(output)) {
          return resolve({ status: 'not_signed_in', fix: SIGN_IN });
        }
        if (/api key/i.test(output)) {
          return resolve({ status: 'not_signed_in', fix: SIGN_IN_PLAN });
        }
        if (!error && /logged in/i.test(output)) return resolve({ status: 'ready' });
        if (!error) return resolve({ status: 'ready' });
        if (error.code === 1) return resolve({ status: 'not_signed_in', fix: SIGN_IN });
        resolve({ status: 'unknown', fix: 'Update it with: npm install -g @openai/codex' });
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

    const args = [...FLAGS, ...(this.#model ? ['--model', this.#model] : []), '-C', cwd, '-'];
    const payload = `${instructions}\n\n${input}`;
    return new Promise((resolve, reject) => {
      const child = execFile(
        'codex',
        args,
        {
          cwd,
          env: codexEnv(),
          timeout: this.#timeoutMs,
          killSignal: 'SIGKILL',
          maxBuffer: 64 * 1024 ** 2,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          this.#running.delete(child);
          const parsed = parseOutput(stdout);
          if (!error && !parsed.error && parsed.text !== undefined) {
            return resolve(parsed.text);
          }
          if (error?.code === 'ENOENT') {
            this.calls--;
            return reject(new AiError('not_installed', 'Codex CLI is not installed.'));
          }
          if (error?.killed && error.signal === 'SIGKILL') {
            const seconds = Math.round(this.#timeoutMs / 1000);
            const message = `Codex CLI did not answer within ${seconds} seconds.`;
            return reject(new AiError('timeout', message));
          }
          reject(toError(parsed.error, stderr));
        },
      );
      this.#running.add(child);
      child.stdin?.on('error', () => {});
      child.stdin?.end(payload);
    });
  }
}

function codexEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of SESSION_VARIABLES) delete env[name];
  // Never bill an API key the user did not give to evdnt.
  delete env.OPENAI_API_KEY;
  delete env.CODEX_API_KEY;
  return env;
}

function parseOutput(stdout: string): { text?: string; error?: string } {
  let finalAnswer: string | undefined;
  let lastMessage: string | undefined;
  let error: string | undefined;

  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event: CodexEvent;
    try {
      const value: unknown = JSON.parse(trimmed);
      if (typeof value !== 'object' || value === null) continue;
      event = value as CodexEvent;
    } catch {
      continue;
    }

    if (event.type === 'item.completed' && event.item?.type === 'agent_message' && typeof event.item.text === 'string') {
      lastMessage = event.item.text;
      if (event.item.phase === 'final_answer') finalAnswer = event.item.text;
    } else if (event.type === 'error' && typeof event.message === 'string') {
      error = event.message;
    } else if (event.type === 'turn.failed' && typeof event.error?.message === 'string') {
      error = event.error.message;
    }
  }
  return { text: finalAnswer ?? lastMessage, error };
}

function sanitize(raw: string): string {
  const firstLine = raw.trim().split('\n')[0] ?? '';
  const cleaned = redact(firstLine).text.replace(/\s+/g, ' ').trim().slice(0, MAX_DIAGNOSTIC_LENGTH);
  return cleaned || 'it stopped without a reason';
}

function toError(eventError: string | undefined, stderr: string): AiError {
  const details = sanitize(eventError || stderr);
  if (/401|unauthorized|not logged in|not signed in|authentication|token expired|codex login/i.test(details)) {
    const message = 'Codex CLI is not signed in. Run `codex login`, sign in, then run evdnt again.';
    return new AiError('not_signed_in', message);
  }
  if (/429|\b(?:usage|session|weekly|rate) limit|quota|too many requests|hit your .*limit/i.test(details)) {
    return new AiError('usage_limit', `Codex usage limit reached: ${details}`);
  }
  return new AiError('other', `Codex CLI failed: ${details}`);
}
