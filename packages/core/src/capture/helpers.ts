import { readdir } from 'node:fs/promises';
import { isAbsolute, relative } from 'node:path';
import type { SessionExtract } from './types';

export interface ExtractEntry {
  kind: 'prompt' | 'reply' | 'command' | 'file';
  at: number;
  text: string;
}

const MAX_COMMAND_LENGTH = 500;

/** How each of evdnt's own prompts in `packages/core/prompts` begins. A test keeps them in step. */
export const EVDNT_PROMPT_OPENINGS = [
  'You write my work log.',
  'You keep my work log tidy.',
  'You fill a gap in my work log.',
  'You write my report about one week, month or year of my work.',
];

/**
 * Whether a prompt is one of evdnt's own AI calls: one of its prompts, followed by its data. These
 * are never the user's work, also when the tool saved no project folder for them.
 */
export function isEvdntRequest(prompt: string): boolean {
  const text = prompt.trimStart();
  return EVDNT_PROMPT_OPENINGS.some((opening) => text.startsWith(opening)) && text.includes('<work_data>');
}

export async function listDir(folder: string, unreadable: string[]): Promise<string[]> {
  try {
    return (await readdir(folder)).sort();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') unreadable.push(folder);
    return [];
  }
}

/** Heredocs carry file contents, so only their first line is kept. */
export function shortenCommand(command: string): string {
  const text = command
    .replace(/(<<-?\s*(['"]?)([\w-]+)\2[^\n]*)\n[\s\S]*?(?:\n[ \t]*\3[ \t]*(?=\n|$)|$)/g, '$1 …')
    .trim();
  return text.length > MAX_COMMAND_LENGTH ? `${text.slice(0, MAX_COMMAND_LENGTH)}…` : text;
}

export function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel);
}

export function buildExtract(
  entries: ExtractEntry[],
  cwd: string,
  replyPrefix: string,
): SessionExtract {
  const files = new Set<string>();
  const parts: string[] = [];
  for (const { kind, text } of entries) {
    if (kind === 'file') {
      files.add(isAbsolute(text) && isInside(cwd, text) ? relative(cwd, text) : text);
    } else {
      parts.push({ prompt: 'User: ', reply: replyPrefix, command: '$ ' }[kind] + text);
    }
  }
  const filesTouched = [...files].sort();
  if (filesTouched.length > 0) {
    parts.push(['Files touched:', ...filesTouched.map((f) => `- ${f}`)].join('\n'));
  }
  return { text: parts.join('\n\n'), filesTouched };
}
