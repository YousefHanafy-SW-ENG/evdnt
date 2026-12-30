import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export type FakeState = 'ready' | 'signed_out';

export interface FakeCall {
  tool: 'claude' | 'codex' | 'agy';
  kind: 'day' | 'merge' | 'commits' | 'report' | 'other';
  /** Everything the program was given: instructions and input. */
  text: string;
  cwd: string;
}

/**
 * Writes fake `claude`, `codex` and `agy` programs into `<home>/bin`. They answer like the real
 * tools do, in each tool's own output format, with entries named after the tool, and log every call.
 * Nothing is sent anywhere. A tool that is not listed is not installed.
 */
export function installFakeAis(home: string, tools: Partial<Record<FakeCall['tool'], FakeState>>) {
  const bin = join(home, 'bin');
  const log = join(home, 'fake-calls.jsonl');
  mkdirSync(bin, { recursive: true });
  for (const [tool, state] of Object.entries(tools)) {
    const file = join(bin, tool);
    writeFileSync(file, program(tool as FakeCall['tool'], state, log));
    chmodSync(file, 0o755);
  }
  return {
    bin,
    calls: (): FakeCall[] =>
      existsSync(log)
        ? readFileSync(log, 'utf8')
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as FakeCall)
        : [],
  };
}

function program(tool: FakeCall['tool'], state: FakeState, log: string): string {
  return `#!${process.execPath}
const fs = require('node:fs');
const tool = ${JSON.stringify(tool)};
const state = ${JSON.stringify(state)};
const args = process.argv.slice(2);
const isStatus = (tool === 'claude' && args[0] === 'auth') || (tool === 'codex' && args[0] === 'login') || (tool === 'agy' && args[0] === 'login');
if (isStatus) {
  if (tool === 'claude') console.log(JSON.stringify({ loggedIn: state === 'ready' }));
  else console.log(state === 'ready' ? 'Logged in using ChatGPT' : 'Not logged in');
  process.exit(state === 'ready' ? 0 : 1);
}
let stdin = fs.readFileSync(0, 'utf8');
let text = stdin;
if (tool === 'claude') text = args[args.indexOf('--system-prompt') + 1] + '\\n\\n' + stdin;
if (tool === 'agy') text = JSON.parse(stdin.trim()).message.content;
const kind = text.startsWith('You write my report') ? 'report'
  : text.startsWith('You keep my work log tidy') ? 'merge'
  : text.startsWith('You fill a gap') ? 'commits'
  : text.startsWith('You write my work log') ? 'day' : 'other';
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ tool, kind, text, cwd: process.cwd() }) + '\\n');
if (state !== 'ready') {
  process.stderr.write('401 not logged in');
  process.exit(1);
}
const name = { claude: 'Claude', codex: 'Codex', agy: 'Antigravity' }[tool];
const item = {
  title: name + ' entry',
  type: 'Feature',
  problem: 'A problem.',
  what_i_did: 'I did it.',
  result: 'It works.',
  interview_story: 'A story.',
  interview_question: 'A question?',
  resume_bullet: 'Built a thing.',
  tech: ['TypeScript'],
  skills: ['Testing'],
};
const ids = [...text.matchAll(/<entry id="([^"]+)">/g)].map((m) => m[1]);
const reply =
  kind === 'report' ? { headline: name + ' report', highlights: ids.slice(0, 1).map((entry) => ({ entry, text: 'It works.' })), learned: 'A thing.', next: 'More tests.' }
  : kind === 'merge' ? { matches: [] }
  : kind === 'commits' ? { items: [] }
  : { summary: name + ' summary.', items: [item] };
const json = JSON.stringify(reply);
if (tool === 'claude') console.log(JSON.stringify({ type: 'result', is_error: false, result: json }));
if (tool === 'codex') console.log(JSON.stringify({ type: 'item.completed', item: { id: 'i0', type: 'agent_message', text: json, phase: 'final_answer' } }));
if (tool === 'agy') console.log(JSON.stringify({ event: 'result', result: { status: 'SUCCESS', response: json } }));
`;
}

/** A Codex CLI session in a repo folder, as Codex writes it. `at` is local time, such as `2026-03-10T11:00`. */
export function codexSession(home: string, id: string, folder: string, at: string, prompt: string) {
  const timestamp = new Date(at).toISOString();
  const day = timestamp.slice(0, 10).replaceAll('-', '/');
  const file = join(home, '.codex/sessions', day, `rollout-${id}.jsonl`);
  mkdirSync(join(file, '..'), { recursive: true });
  const rows = [
    { timestamp, type: 'session_meta', payload: { id, cwd: join(home, folder), history_mode: 'paginated' } },
    {
      timestamp,
      type: 'event_msg',
      payload: { type: 'item_completed', item: { type: 'UserMessage', id: `${id}-u`, content: [{ type: 'text', text: prompt }] } },
    },
    {
      timestamp,
      type: 'event_msg',
      payload: { type: 'item_completed', item: { type: 'AgentMessage', id: `${id}-a`, content: [{ type: 'text', text: 'Done.' }] } },
    },
  ];
  writeFileSync(file, rows.map((row) => `${JSON.stringify(row)}\n`).join(''));
}
