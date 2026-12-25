import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir, hostname } from 'node:os';
import { join } from 'node:path';

/** This laptop's name. Kept in a file, because the network can change the name of a computer. */
export async function machineName(): Promise<string> {
  const folder = join(homedir(), '.evdnt');
  const file = join(folder, 'machine');
  const saved = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  if (saved.trim()) return saved.trim();
  // The random part tells two laptops with the same name apart.
  const name = `${hostname().split('.')[0] || 'laptop'}-${randomBytes(2).toString('hex')}`;
  await mkdir(folder, { recursive: true, mode: 0o700 });
  await writeFile(file, `${name}\n`, { mode: 0o600 });
  return name;
}
