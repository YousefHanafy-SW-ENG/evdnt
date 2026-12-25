import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const text = z.string().trim().min(1);

const configSchema = z.object({
  /** The session folders to read, each with an account label. */
  sources: z
    .array(
      z.object({
        tool: z.enum(['claude_code', 'codex', 'gemini_cli', 'cursor']),
        label: text,
        path: text,
      }),
    )
    .min(1)
    .default([{ tool: 'claude_code', label: 'personal', path: '~/.claude' }]),
  /** Emails the user commits with, besides git's own user.email. */
  emails: z.array(text).default([]),
});

export type Config = z.infer<typeof configSchema>;

/** Reads ~/.evdnt/config.json. A missing file gives the defaults; a broken one is an error. */
export async function readConfig(): Promise<Config> {
  const path = join(homedir(), '.evdnt', 'config.json');
  let content = '{}';
  try {
    content = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  let value: unknown;
  try {
    value = JSON.parse(content);
  } catch {
    throw new Error(`${path} is not valid JSON. Fix it, then run evdnt again.`);
  }
  const result = configSchema.safeParse(value);
  if (!result.success) throw new Error(`${path} has a mistake:\n${z.prettifyError(result.error)}`);
  return result.data;
}
