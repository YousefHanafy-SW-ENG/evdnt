import { ClaudeCodeProvider, runDaily, type AiProvider, type DailyEvent } from '@evdnt/core';
import { createProgress } from './progress';

/** Plain `evdnt` and `evdnt --days N`. */
export async function runEvdnt(
  { days }: { days?: number },
  provider: AiProvider = new ClaudeCodeProvider(),
): Promise<void> {
  const start = Date.now();
  const progress = createProgress();
  const onInterrupt = () => {
    progress.stop();
    console.error('Stopped. The days listed above are saved; the next run does the rest.');
    // A transaction that is still open is never committed, so no day is half saved.
    process.exit(130);
  };
  process.once('SIGINT', onInterrupt);
  process.once('SIGTERM', onInterrupt);

  const onEvent = (event: DailyEvent) => {
    if (event.type === 'progress') progress.show(event.text);
    else if (event.type === 'warning') progress.around(() => console.error(`! ${event.text}`));
    else progress.around(() => dayLines(event).forEach((line) => console.log(line)));
  };
  try {
    const { finished, unfinished } = await runDaily({ provider, days, onEvent });
    progress.stop();
    const calls = `${plural(provider.calls, 'AI call')}, ${duration(Date.now() - start)}`;
    if (finished + unfinished === 0) {
      console.log(`Nothing new since the last run. ${calls}.`);
      return;
    }
    const left = unfinished > 0 ? `, ${unfinished} unfinished` : '';
    console.log(`\nSaved ${plural(finished, 'project day')}${left}. ${calls}.`);
  } catch (error) {
    progress.stop();
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    process.off('SIGINT', onInterrupt);
    process.off('SIGTERM', onInterrupt);
  }
}

export function dayLines(day: Extract<DailyEvent, { type: 'day' }>): string[] {
  const start = `${day.date}  ${clean(day.project)}`;
  if (day.unfinished) return [`${start}  unfinished, evdnt will try again next run: ${day.unfinished}`];
  if (day.items.length === 0) return [`${start}  no work items`];
  return day.items.map(
    ({ title, type, isUpdate }) => `${start}  ${type}: ${clean(title)}${isUpdate ? ' (updated)' : ''}`,
  );
}

/** Titles come from an AI, so they may not move the cursor or start a new line. */
function clean(text: string): string {
  return text.replace(/[\p{Cc}\s]+/gu, ' ').trim();
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}
