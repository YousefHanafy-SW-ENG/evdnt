import { execFile, type ChildProcess } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { aiFolder } from '../home';
import { redact } from '../redact/index';
import { askForJson } from './summarize';
import { AiError, type AiProvider, type AiStatus, type Prompt, type SummaryResult } from './types';

export interface AntigravityOptions {
  /** A model slug accepted by `agy --model`. Defaults to the CLI's configured model. */
  model?: string;
  /** For one call. */
  timeoutMs?: number;
}

interface ResultPayload {
  status?: string;
  response?: unknown;
  error?: unknown;
}

interface StreamEvent {
  event?: string;
  result?: ResultPayload;
  status?: string;
  response?: unknown;
  error?: unknown;
}

const INSTALL = 'Install Antigravity CLI from https://antigravity.google. Then run `agy login`.';
const SIGN_IN = 'Run `agy login` and sign in.';
const SIGN_IN_PLAN = 'Run `agy login` with your Google account (evdnt does not bill API keys).';

/** Session-only settings denying all agent tool namespaces (Deny > Ask > Allow). */
const DENY_ALL_TOOLS_SETTINGS = JSON.stringify({
  permissions: {
    deny: [
      'read_file(*)',
      'write_file(*)',
      'command(*)',
      'read_url(*)',
      'execute_url(*)',
      'download_url(*)',
      'mcp(*)',
    ],
  },
});

const FLAGS = [
  '--input-format',
  'stream-json',
  '--output-format',
  'stream-json',
  '--disable-slash-commands',
  '--no-server',
  '--settings',
  DENY_ALL_TOOLS_SETTINGS,
];

const MAX_DIAGNOSTIC_LENGTH = 300;

/** Writes summaries with the user's own Antigravity CLI (`agy`) and plan. */
export class AntigravityProvider implements AiProvider {
  readonly name = 'Antigravity';
  calls = 0;
  readonly #model?: string;
  readonly #timeoutMs: number;
  readonly #running = new Set<ChildProcess>();

  constructor({ model, timeoutMs = 5 * 60_000 }: AntigravityOptions = {}) {
    this.#model = model;
    this.#timeoutMs = timeoutMs;
  }

  summarize<T>(prompt: Prompt<T>, input: string): Promise<SummaryResult<T>> {
    return askForJson((instructions, data) => this.#ask(instructions, data), prompt, input);
  }

  check(): Promise<AiStatus> {
    return new Promise((resolve) => {
      const options = { cwd: homedir(), env: antigravityEnv(), timeout: 20_000, windowsHide: true };
      const child = execFile('agy', ['login', '--status'], options, (error, stdout, stderr) => {
        if (error?.code === 'ENOENT') return resolve({ status: 'not_installed', fix: INSTALL });
        const output = `${stdout}\n${stderr}`.trim();
        if (/api key/i.test(output)) return resolve({ status: 'not_signed_in', fix: SIGN_IN_PLAN });
        if (!error) return resolve({ status: 'ready' });
        if (
          /not signed in|not logged in|authentication required|unauthenticated|signed out/i.test(output) ||
          error.code === 1
        ) {
          return resolve({ status: 'not_signed_in', fix: SIGN_IN });
        }
        resolve({ status: 'unknown', fix: 'Update it with: agy update' });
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

    const args = [...FLAGS, ...(this.#model ? ['--model', this.#model] : [])];
    const message = `${JSON.stringify({
      event: 'user',
      message: { content: `${instructions}\n\n${input}` },
    })}\n`;
    return new Promise((resolve, reject) => {
      const child = execFile(
        'agy',
        args,
        {
          cwd,
          env: antigravityEnv(),
          timeout: this.#timeoutMs,
          killSignal: 'SIGKILL',
          maxBuffer: 64 * 1024 ** 2,
          windowsHide: true,
        },
        (error, stdout, stderr) => {
          this.#running.delete(child);
          const result = parseOutput(stdout);
          if (result && result.status === 'SUCCESS' && typeof result.response === 'string') {
            return resolve(result.response);
          }
          if (error?.code === 'ENOENT') {
            this.calls--;
            return reject(new AiError('not_installed', 'Antigravity CLI is not installed.'));
          }
          if (error?.killed && error.signal === 'SIGKILL') {
            const seconds = Math.round(this.#timeoutMs / 1000);
            const msg = `Antigravity did not answer within ${seconds} seconds.`;
            return reject(new AiError('timeout', msg));
          }
          reject(toError(result, stderr));
        },
      );
      this.#running.add(child);
      child.stdin?.on('error', () => {});
      child.stdin?.end(message);
    });
  }
}

function antigravityEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Never bill an API key the user did not give to evdnt.
  delete env.GEMINI_API_KEY;
  delete env.GOOGLE_API_KEY;
  delete env.GOOGLE_CLOUD_API_KEY;
  delete env.ANTIGRAVITY_API_KEY;
  delete env.AI_AGENT;
  return env;
}

function parseOutput(stdout: string): ResultPayload | undefined {
  let result: ResultPayload | undefined;
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    let event: StreamEvent;
    try {
      const value: unknown = JSON.parse(trimmed);
      if (typeof value !== 'object' || value === null) continue;
      event = value as StreamEvent;
    } catch {
      continue;
    }
    if (event.event === 'result' && event.result && typeof event.result === 'object') {
      result = event.result;
    } else if (typeof event.status === 'string' && ('response' in event || 'error' in event)) {
      result = event;
    }
  }
  return result;
}

function sanitize(raw: string): string {
  const firstLine = raw.trim().split('\n')[0] ?? '';
  const cleaned = redact(firstLine).text.replace(/\s+/g, ' ').trim().slice(0, MAX_DIAGNOSTIC_LENGTH);
  return cleaned || 'it stopped without a reason';
}

function toError(result: ResultPayload | undefined, stderr: string): AiError {
  const errText = typeof result?.error === 'string' ? result.error : '';
  const details = sanitize(errText || stderr);
  if (/401|unauthenticated|authentication required|not signed in|not logged in|agy login/i.test(details)) {
    const message = 'Antigravity is not signed in. Run `agy login`, sign in, then run evdnt again.';
    return new AiError('not_signed_in', message);
  }
  if (/429|quota|exhausted|\b(?:usage|session|weekly|rate) limit|too many requests|hit your .*limit/i.test(details)) {
    return new AiError('usage_limit', `Antigravity usage limit reached: ${details}`);
  }
  return new AiError('other', `Antigravity failed: ${details}`);
}
