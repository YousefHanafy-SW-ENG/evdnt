import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';

/** Where evdnt keeps its config, database and lock: `EVDNT_HOME`, or `~/.evdnt`. */
export function evdntHome(): string {
  const custom = process.env.EVDNT_HOME?.trim();
  return custom ? resolve(expandHome(custom)) : join(homedir(), '.evdnt');
}

/**
 * The folder evdnt runs AI tools from. Session capture ignores it, so evdnt never logs its own
 * calls. `EVDNT_HOME` does not move it: a run with another home must still know the calls of this one.
 */
export function aiFolder(): string {
  return join(homedir(), '.evdnt', 'ai');
}

/** Replaces a leading `~`, which only a shell understands. */
export function expandHome(path: string): string {
  return path.replace(/^~(?=[\\/]|$)/, () => homedir());
}

/** The opposite of `expandHome`, to show and save short paths. */
export function shortenHome(path: string): string {
  const home = homedir();
  return path === home || path.startsWith(home + sep) ? `~${path.slice(home.length)}` : path;
}

/** A path as it can be pasted into a shell. */
export function shellPath(path: string): string {
  const short = shortenHome(path);
  return /^[\w@%+=:,./~-]+$/.test(short) ? short : `'${path.replaceAll("'", `'\\''`)}'`;
}
