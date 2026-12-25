import { createReadStream } from 'node:fs';

/**
 * Yields the non-empty lines of a file without loading it whole. Not `node:readline`, which also
 * splits on U+2028 and U+2029; those are legal inside JSON strings.
 */
export async function* readLines(path: string): AsyncGenerator<string> {
  let rest = '';
  for await (const chunk of createReadStream(path, 'utf8')) {
    const lines = (rest + chunk).split('\n');
    rest = lines.pop()!;
    for (const line of lines) if (line.trim()) yield line;
  }
  if (rest.trim()) yield rest;
}
