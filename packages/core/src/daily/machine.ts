import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { evdntHome } from '../home';

const machineFile = () => join(evdntHome(), 'machine');

/** The name this laptop got in its first run, or undefined before that. */
export async function savedMachineName(): Promise<string | undefined> {
  const saved = await readFile(machineFile(), 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  return saved.trim() || undefined;
}

/** This laptop's name. Kept in a file, because the network can change the name of a computer. */
export async function machineName(): Promise<string> {
  const saved = await savedMachineName();
  if (saved) return saved;
  // The random part tells two laptops with the same name apart.
  const name = `${hostname().split('.')[0] || 'laptop'}-${randomBytes(2).toString('hex')}`;
  await mkdir(evdntHome(), { recursive: true, mode: 0o700 });
  await writeFile(machineFile(), `${name}\n`, { mode: 0o600 });
  return name;
}
