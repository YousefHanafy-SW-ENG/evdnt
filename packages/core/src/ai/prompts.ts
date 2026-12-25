import { readFile } from 'node:fs/promises';

/**
 * Reads a file from `packages/core/prompts`. The builds of core and cli copy that folder next to
 * their output; when running from source it is two folders up.
 */
export async function loadPrompt(name: string): Promise<string> {
  try {
    return await readFile(new URL(`./prompts/${name}.md`, import.meta.url), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    return readFile(new URL(`../../prompts/${name}.md`, import.meta.url), 'utf8');
  }
}
