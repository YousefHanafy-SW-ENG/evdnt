import { spawn } from 'node:child_process';

type Command = [name: string, ...args: string[]];

const COPY: Partial<Record<NodeJS.Platform, Command[]>> = { darwin: [['pbcopy']], win32: [['clip']] };
const PASTE: Partial<Record<NodeJS.Platform, Command[]>> = {
  darwin: [['pbpaste']],
  win32: [['powershell', '-NoProfile', '-Command', 'Get-Clipboard']],
};
const LINUX_COPY: Command[] = [['wl-copy'], ['xclip', '-selection', 'clipboard'], ['xsel', '-ib']];
const LINUX_PASTE: Command[] = [['wl-paste', '-n'], ['xclip', '-selection', 'clipboard', '-o'], ['xsel', '-ob']];

export interface Clipboard {
  /** Returns false when this computer has no clipboard that evdnt can use. */
  copy(text: string): Promise<boolean>;
  read(): Promise<string | undefined>;
}

export const clipboard: Clipboard = {
  async copy(text) {
    for (const command of COPY[process.platform] ?? LINUX_COPY) {
      if ((await run(command, text)) !== undefined) return true;
    }
    return false;
  },
  async read() {
    for (const command of PASTE[process.platform] ?? LINUX_PASTE) {
      const text = await run(command);
      if (text !== undefined) return text;
    }
    return undefined;
  },
};

/** The text goes through stdin, because other users of the computer can see the arguments of a program. */
function run([name, ...args]: Command, input?: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    const child = spawn(name, args, { stdio: ['pipe', input === undefined ? 'pipe' : 'ignore', 'ignore'] });
    let output = '';
    child.stdout?.on('data', (chunk) => (output += String(chunk)));
    child.on('error', () => resolve(undefined));
    // `close` waits for all output. `wl-copy` stays open in the background, but has no output here.
    child.on('close', (code) => resolve(code === 0 ? output : undefined));
    child.stdin?.on('error', () => {}).end(input ?? '');
  });
}
