import type { AiProvider, Prompt, SummaryResult } from '@evdnt/core';

const SECONDS = 4;

/**
 * Stands in for the AI in `pnpm demo`, so that Generate can be tried without asking a real one. It
 * only repeats what the entries say.
 */
export class DemoAi implements AiProvider {
  readonly name = 'Demo';
  calls = 0;

  check = async () => ({ status: 'ready' }) as const;

  async summarize<T>({ schema }: Prompt<T>, input: string): Promise<SummaryResult<T>> {
    this.calls++;
    await new Promise((resolve) => setTimeout(resolve, SECONDS * 1000));
    const entries = [...input.matchAll(/<entry id="([^"]+)">\n(\{.*?\n\})\n<\/entry>/gs)].map(([, id, json]) => {
      return { id: id!, ...(JSON.parse(json!) as { title: string; result: string; star_story: boolean }) };
    });
    const best = entries.sort((a, b) => Number(b.star_story) - Number(a.star_story)).slice(0, 3);
    const reply = {
      headline: `Sample text, because the demo asks no AI: ${best[0]?.title ?? 'no work'} and more.`,
      highlights: best.map(({ id, result }) => ({ entry: id, text: result })),
      learned: 'In your own log, this says what your work taught you.',
      next: 'In your own log, this suggests one thing to do next.',
    };
    return { status: 'ok', data: schema.parse(reply) };
  }
}
