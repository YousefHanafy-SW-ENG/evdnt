import { z } from 'zod';
import { AiError, type Prompt, type SummaryResult } from './types';

/** Sends instructions and input to an AI and returns its text. Throws an AiError if it cannot. */
export type Ask = (instructions: string, input: string) => Promise<string>;

/** The part all providers share: check the reply, and ask once more if it is not valid. */
export async function askForJson<T>(
  ask: Ask,
  { instructions, schema }: Prompt<T>,
  input: string,
): Promise<SummaryResult<T>> {
  try {
    const first = parseReply(await ask(instructions, input), schema);
    if ('data' in first) return { status: 'ok', data: first.data };

    const note = `Your last reply to this input was rejected: ${first.problem}\nReply again with only the JSON object.`;
    const second = parseReply(await ask(`${instructions}\n\n${note}`, input), schema);
    if ('data' in second) return { status: 'ok', data: second.data };
    return { status: 'bad_reply', reason: `The AI replied twice without valid JSON: ${second.problem}` };
  } catch (error) {
    if (!(error instanceof AiError)) throw error;
    return { status: 'unavailable', cause: error.failure, reason: error.message };
  }
}

function parseReply<T>(reply: string, schema: z.ZodType<T>): { data: T } | { problem: string } {
  // Models sometimes add a markdown fence or a sentence around the object.
  const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return { problem: 'it was not valid JSON.' };
  }
  const result = schema.safeParse(value);
  return result.success ? { data: result.data } : { problem: z.prettifyError(result.error) };
}
