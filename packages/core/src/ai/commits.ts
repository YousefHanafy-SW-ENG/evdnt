import { z } from 'zod';
import { redact } from '../redact/index';
import { buildInput, itemTextSchema, MAX_EXTRACT_BYTES, section, type ItemText } from './day';
import { loadPrompt } from './prompts';
import type { AiProvider, Prompt, SummaryResult } from './types';

/** One project's commits of one month, for a time without sessions. */
export interface CommitMonth {
  project: string;
  commits: { date: string; message: string }[];
  /** Entries that already tell about work in this month. */
  logged: { title: string; whatIDid: string }[];
}

export interface CommitItem {
  text: ItemText;
  /** Positions in `commits`, from 0. */
  commits: number[];
}

/** Longer first lines are cut when a month has too many commits for one call. */
const MAX_SUBJECT_LENGTH = 200;

/** One AI call. Commits do not show reasons or feelings, so the interview fields stay empty. */
export async function summarizeCommits(
  provider: AiProvider,
  month: CommitMonth,
): Promise<SummaryResult<CommitItem[]>> {
  const prompt: Prompt<z.infer<ReturnType<typeof commitsSchema>>> = {
    instructions: await loadPrompt('commits'),
    schema: commitsSchema(month.commits.length),
  };
  const clean = (text: string) => redact(text).text;
  const messages = month.commits.map((c) => clean(c.message));
  const isTooLong = messages.reduce((sum, m) => sum + Buffer.byteLength(m), 0) > MAX_EXTRACT_BYTES;
  const shown = isTooLong ? messages.map((m) => m.split('\n')[0]!.slice(0, MAX_SUBJECT_LENGTH)) : messages;
  const input = buildInput(
    [`Project: ${clean(month.project)}`],
    [
      ...month.logged.map((item) => section('already_logged', clean(`${item.title}\n${item.whatIDid}`))),
      ...shown.map((message, i) => section('commit', `Number: ${i + 1}\nDate: ${month.commits[i]!.date}\n${message}`)),
    ],
  );
  const result = await provider.summarize(prompt, input);
  if (result.status !== 'ok') return result;
  const data = result.data.items.map(({ commits, ...text }) => ({
    text: { ...text, interview_story: '', interview_question: '' },
    commits: commits.map((n) => n - 1),
  }));
  return { status: 'ok', data };
}

function commitsSchema(count: number) {
  const maybe = z.string().trim().default('');
  const item = itemTextSchema.omit({ interview_story: true, interview_question: true }).extend({
    problem: maybe,
    result: maybe,
    commits: z.array(z.int().min(1).max(count)).min(1),
  });
  return z.object({ items: z.array(item) });
}
