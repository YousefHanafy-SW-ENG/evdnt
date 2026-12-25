import { z } from 'zod';
import { redact } from '../redact/index';
import { buildInput, MAX_EXTRACT_BYTES, section } from './day';
import { loadPrompt } from './prompts';
import type { AiProvider, Prompt, SummaryResult } from './types';

export interface ReportEntry {
  id: string;
  project: string;
  lastDate: string;
  title: string;
  type: string;
  problem: string;
  whatIDid: string;
  result: string;
  tech: string[];
  skills: string[];
  star: boolean;
}

/** The work of one week, month or year. */
export interface ReportInput {
  period: 'week' | 'month' | 'year';
  /** Such as `December 2026`. */
  name: string;
  isInProgress: boolean;
  /** Oldest first. */
  entries: ReportEntry[];
  summaries: { date: string; project: string; text: string }[];
  /** Tech that no earlier entry has. */
  newTech: string[];
}

export const MAX_HIGHLIGHTS = 5;

export interface ReportText {
  headline: string;
  /** `entry` is the id of an entry in the input. */
  highlights: { entry: string; text: string }[];
  learned: string;
  next: string;
}

/** One AI call for the whole report. */
export async function writeReport(provider: AiProvider, input: ReportInput): Promise<SummaryResult<ReportText>> {
  const { text, entries } = toText(input);
  const prompt: Prompt<ReportText> = { instructions: await loadPrompt('report'), schema: reportSchema(input, entries) };
  return provider.summarize(prompt, text);
}

/** How much of each entry is sent. A year of work can be too long to send in full. */
const DETAILS: ((entry: ReportEntry) => object)[] = [
  ({ problem, whatIDid, result, tech, skills }) => ({ problem, what_i_did: whatIDid, result, tech, skills }),
  ({ result, tech, skills }) => ({ result, tech, skills }),
  ({ result }) => ({ result }),
  () => ({}),
];

function toText(input: ReportInput): { text: string; entries: ReportEntry[] } {
  // Entries can hold text the user typed in the dashboard.
  const clean = (value: unknown) => redact(typeof value === 'string' ? value : JSON.stringify(value, null, 2)).text;
  const header = [
    `Period: ${input.name} (one ${input.period})`,
    ...(input.isInProgress ? [`This ${input.period} is still in progress.`] : []),
  ];
  const build = (entries: ReportEntry[], details: (entry: ReportEntry) => object, withSummaries: boolean) => {
    const summaries = withSummaries ? input.summaries : [];
    return buildInput(header, [
      ...summaries.map((s) => section('day_summary', clean({ day: s.date, project: s.project, summary: s.text }))),
      ...entries.map((entry) => {
        const { id, project, lastDate: day, title, type, star } = entry;
        // The id is not redacted: it has to come back unchanged.
        return `<entry id="${id}">\n${clean({ project, day, title, type, star_story: star, ...details(entry) })}\n</entry>`;
      }),
      ...(input.newTech.length > 0 ? [section('new_tech', clean(input.newTech.join(', ')))] : []),
    ]);
  };
  const fits = (text: string) => Buffer.byteLength(text) <= MAX_EXTRACT_BYTES;
  for (const [i, details] of DETAILS.entries()) {
    const text = build(input.entries, details, i < 2);
    if (fits(text)) return { text, entries: input.entries };
  }
  // Thousands of entries: star stories first, then the newest.
  let entries = [...input.entries].reverse().sort((a, b) => Number(b.star) - Number(a.star));
  let text: string;
  do {
    entries = entries.slice(0, Math.floor(entries.length * 0.8));
    text = build(entries, DETAILS.at(-1)!, false);
  } while (!fits(text) && entries.length > 1);
  return { text, entries };
}

const numbersIn = (text: string) => text.match(/\d+(?:[.,]\d+)*/g) ?? [];

function reportSchema(input: ReportInput, entries: ReportEntry[]) {
  const ids = new Set(entries.map((entry) => entry.id));
  // evdnt shows the counts itself, so the AI may only repeat numbers that are part of the work.
  const { name, newTech, summaries } = input;
  const source = entries.map((e) => [e.project, e.title, e.problem, e.whatIDid, e.result, ...e.tech, ...e.skills]);
  const known = new Set(
    numbersIn([name, ...newTech, ...summaries.flatMap((s) => [s.project, s.text]), ...source.flat()].join('\n')),
  );
  const prose = z
    .string()
    .trim()
    .refine((text) => numbersIn(text).every((n) => known.has(n)), 'has a number that is not in the work data');
  const required = prose.refine((text) => text !== '', 'cannot be empty');
  return z.object({
    headline: required,
    highlights: z
      .array(
        z.object({
          entry: z.string().refine((id) => ids.has(id), 'is not the id of an entry in the work data'),
          text: required,
        }),
      )
      .max(MAX_HIGHLIGHTS)
      .refine((all) => new Set(all.map((h) => h.entry)).size === all.length, 'use each entry at most once'),
    learned: prose,
    next: prose,
  });
}
