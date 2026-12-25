import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { vi } from 'vitest';
import type { AiProvider, AiStatus, ItemText, SummaryResult } from '../src/index';

export const EMAIL = 'me@example.com';

export const item = (title: string, over: Partial<ItemText> = {}): ItemText => ({
  title,
  type: 'Feature',
  problem: `Problem of ${title}`,
  what_i_did: `Work on ${title}`,
  result: `Result of ${title}`,
  interview_story: `Story of ${title}`,
  interview_question: `Question about ${title}`,
  resume_bullet: `Built ${title}`,
  tech: ['TypeScript'],
  skills: ['Debugging'],
  ...over,
});

type Failure = Exclude<SummaryResult<unknown>, { status: 'ok' }>;
export const fail = (cause: 'usage_limit' | 'timeout', reason: string): Failure => ({
  status: 'unavailable',
  cause,
  reason,
});

/** A temporary home folder with its own git settings, so nothing real is read or written. */
export function createHome() {
  const home = realpathSync(mkdtempSync(join(tmpdir(), 'evdnt-daily-')));
  vi.stubEnv('TZ', 'America/New_York');
  vi.stubEnv('HOME', home);
  vi.stubEnv('USERPROFILE', home);
  vi.stubEnv('DATABASE_URL', '');
  vi.stubEnv('DATABASE_AUTH_TOKEN', '');
  for (const name of ['EVDNT_HOME', 'EVDNT_AI', 'EVDNT_PASSWORD', 'CLAUDE_CONFIG_DIR']) vi.stubEnv(name, '');
  vi.stubEnv('GIT_CONFIG_GLOBAL', join(home, '.gitconfig'));
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  write('.gitconfig', `[user]\n\tname = Me\n\temail = ${EMAIL}\n`);

  function write(path: string, content: string) {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), content);
  }

  const rows = new Map<string, object[]>();
  let count = 0;
  /** Adds rows to a transcript. `at` is New York time, such as `2026-03-02 09:00`. */
  function addRow(session: string, cwd: string, at: string, row: object) {
    const list = rows.get(session) ?? [];
    const timestamp = new Date(at.replace(' ', 'T')).toISOString();
    list.push({ uuid: `row-${++count}`, timestamp, cwd: join(home, cwd), ...row });
    rows.set(session, list);
    write(transcript(session), list.map((r) => `${JSON.stringify(r)}\n`).join(''));
  }
  const transcript = (session: string) => `.claude/projects/p/${session}.jsonl`;

  return {
    home,
    write,
    transcript,
    prompt: (session: string, cwd: string, at: string, content: string) =>
      addRow(session, cwd, at, { type: 'user', message: { role: 'user', content } }),
    edit: (session: string, cwd: string, at: string, file: string) =>
      addRow(session, cwd, at, {
        type: 'assistant',
        message: {
          content: [{ type: 'tool_use', id: `t${count}`, name: 'Write', input: { file_path: join(home, file) } }],
        },
      }),
    git(repo: string, at: string, ...args: string[]) {
      const cwd = join(home, repo);
      mkdirSync(cwd, { recursive: true });
      const date = new Date(at.replace(' ', 'T')).toISOString();
      const env = { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date };
      return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: 'pipe' }).trim();
    },
    remove() {
      rmSync(home, { recursive: true, force: true });
    },
  };
}

/** The ids of the entries in the input of a report. */
export const entryIds = (input: string) => [...input.matchAll(/<entry id="([^"]+)">/g)].map(([, id]) => id!);

export const reportReply = (input: string, headline = 'I built things.') => ({
  headline,
  highlights: entryIds(input).slice(0, 1).map((entry) => ({ entry, text: 'It works now.' })),
  learned: 'I learned a thing.',
  next: 'I should test more.',
});

/** An AI whose answers are set by the test. Replies go through the real validation. */
export function mockAi() {
  const ai = {
    name: 'mock',
    calls: 0,
    dayInputs: [] as string[],
    status: { status: 'ready' } as AiStatus,
    check: async () => ai.status,
    mergeInputs: [] as string[],
    /** Items, or a failure, for one project day. */
    onDay: (_input: string): ItemText[] | Failure | Promise<ItemText[]> => [item('Cart')],
    onMerge: (_input: string): object[] | Failure => [],
    reportInputs: [] as string[],
    /** The whole reply for one report, or a failure. */
    onReport: (input: string): object | Failure | Promise<object> => reportReply(input),
    async summarize(prompt: { instructions: string; schema: { parse(v: unknown): unknown } }, input: string) {
      ai.calls++;
      if (prompt.instructions.includes('You write my report')) {
        ai.reportInputs.push(input);
        const report = await ai.onReport(input);
        return 'status' in report ? report : { status: 'ok', data: prompt.schema.parse(report) };
      }
      const isMerge = prompt.instructions.includes('You keep my work log tidy');
      (isMerge ? ai.mergeInputs : ai.dayInputs).push(input);
      const reply = await (isMerge ? ai.onMerge(input) : ai.onDay(input));
      if (!Array.isArray(reply)) return reply;
      const data = isMerge ? { matches: reply } : { summary: 'I worked.', items: reply };
      return { status: 'ok', data: prompt.schema.parse(data) };
    },
  };
  return ai as typeof ai & AiProvider;
}
