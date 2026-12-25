import { z } from 'zod';
import { redact } from '../redact/index';
import { buildInput, itemTextSchema, section, type ItemText } from './day';
import { loadPrompt } from './prompts';
import type { AiProvider, Prompt, SummaryResult } from './types';

export interface ExistingItem {
  text: Omit<ItemText, 'type'> & { type: string };
  firstDate: string;
  lastDate: string;
}

/** New items that continue an existing one. All positions count from 0. */
export interface ItemMatch {
  existing: number;
  new: number[];
  /** The text of the existing and the new items together. */
  combined: ItemText;
}

/** Compares all new items of one project day with the project's recent items, in one AI call. */
export async function matchItems(
  provider: AiProvider,
  day: { project: string; date: string; items: ItemText[] },
  existing: ExistingItem[],
): Promise<SummaryResult<ItemMatch[]>> {
  const prompt: Prompt<z.infer<ReturnType<typeof matchesSchema>>> = {
    instructions: await loadPrompt('merge'),
    schema: matchesSchema(existing.length, day.items.length),
  };
  // Existing items can hold text the user typed in the dashboard.
  const clean = (value: unknown) => redact(JSON.stringify(value, null, 2)).text;
  const input = buildInput(
    [`Project: ${redact(day.project).text}`],
    [
      ...existing.map(({ text, firstDate, lastDate }, i) =>
        section('existing', clean({ number: i + 1, first_day: firstDate, last_day: lastDate, ...text })),
      ),
      ...day.items.map((text, i) => section('new', clean({ number: i + 1, day: day.date, ...text }))),
    ],
  );
  const result = await provider.summarize(prompt, input);
  if (result.status !== 'ok') return result;
  const data = result.data.matches.map((match) => ({
    existing: match.existing - 1,
    new: match.new.map((n) => n - 1),
    combined: match.combined,
  }));
  return { status: 'ok', data };
}

function matchesSchema(existing: number, added: number) {
  const match = z.object({
    existing: z.int().min(1).max(existing),
    new: z.array(z.int().min(1).max(added)).min(1),
    combined: itemTextSchema,
  });
  const isUnique = (numbers: number[]) => new Set(numbers).size === numbers.length;
  return z.object({
    matches: z
      .array(match)
      .refine((all) => isUnique(all.map((m) => m.existing)), 'use each existing entry at most once')
      .refine((all) => isUnique(all.flatMap((m) => m.new)), 'use each new entry at most once'),
  });
}
