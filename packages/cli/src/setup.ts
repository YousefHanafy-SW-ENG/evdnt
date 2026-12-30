import {
  addEmail,
  addFolder,
  resolveAiProvider,
  runDoctor,
  type AiProvider,
  type Check,
} from '@evdnt/core';
import { fail, plural } from './text';

/** `evdnt folder <path> <label>` */
export async function addFolderCommand(path: string, label: string): Promise<void> {
  try {
    const result = await addFolder(path, label);
    if (result === 'added') {
      console.log(`Added ${path} as "${label}". The next evdnt reads it too.`);
      console.log('To add its work of the last year, run: evdnt --days 365');
    } else if (result === 'relabeled') console.log(`${path} was already added. Its label is now "${label}".`);
    else console.log(`${path} is already added as "${label}". Nothing changed.`);
  } catch (error) {
    fail(error);
  }
}

/** `evdnt email <address>` */
export async function addEmailCommand(address: string): Promise<void> {
  try {
    if (await addEmail(address)) {
      console.log(`Added ${address}. Commits with it now count as yours.`);
      console.log('To pick up those of the last week too, run: evdnt --days 7');
    } else {
      console.log(`${address} is already added. Nothing changed.`);
    }
  } catch (error) {
    fail(error);
  }
}

const LABELS = { ok: 'OK', warning: 'WARNING', problem: 'PROBLEM', skipped: 'SKIPPED' };

/** `evdnt doctor` */
export async function doctorCommand(provider?: AiProvider): Promise<void> {
  const ai = provider ?? (await resolveAiProvider(undefined, { ignoreConfigError: true }));
  const checks = await runDoctor({ provider: ai });
  for (const check of checks) console.log(checkLine(check));
  const count = (status: Check['status']) => checks.filter((c) => c.status === status).length;
  const problems = count('problem');
  const warnings = count('warning');
  if (problems > 0) process.exitCode = 1;
  const found = [
    problems > 0 ? plural(problems, 'problem') : '',
    warnings > 0 ? plural(warnings, 'warning') : '',
  ].filter(Boolean);
  console.log(`\n${found.length > 0 ? `Found ${found.join(' and ')}.` : 'Everything works.'}`);
}

export function checkLine({ name, status, text, fix }: Check): string {
  const line = `${LABELS[status].padEnd(8)} ${name}: ${text}${fix ? ` ${fix}` : ''}`;
  // Paths and saved reasons may not move the cursor or start a new line.
  return line.replace(/[\p{Cc}\s]/gu, ' ');
}
