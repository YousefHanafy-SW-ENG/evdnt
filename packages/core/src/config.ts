import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import type { SourceFolder } from './capture/types';
import { evdntHome, expandHome, shellPath, shortenHome } from './home';
import { findJsonMistake } from './json-mistake';

const text = z.string().trim().min(1);

const DEFAULT_SOURCE = { tool: 'claude_code', label: 'personal', path: '~/.claude' } as const;

/** Unknown fields are allowed here and kept when evdnt changes the file. */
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
    .default([DEFAULT_SOURCE]),
  /** Emails the user commits with, besides git's own user.email. */
  emails: z.array(text).default([]),
  /** The AI that writes the summaries. */
  ai: z.enum(['claude_code']).optional(),
  databaseUrl: text.optional(),
  databaseAuthToken: text.optional(),
  /** For the dashboard's login page. */
  password: text.optional(),
  /** The online page. With it, `evdnt` opens this instead of localhost. */
  dashboardUrl: text.optional(),
  /** Where `evdnt online` goes on. The database is only here until the log is copied into it. */
  online: z
    .object({
      step: z.enum(['copy', 'cleanup', 'page']),
      databaseUrl: text.optional(),
      databaseAuthToken: text.optional(),
      /** The database on this laptop before, which can be deleted now. */
      oldFile: text.optional(),
    })
    .optional(),
});

export type Config = z.infer<typeof configSchema>;
type RawConfig = Record<string, unknown>;

export const configPath = () => join(evdntHome(), 'config.json');

/**
 * Reads config.json; environment variables override it. A missing file gives the defaults; a broken
 * one is an error that says where the mistake is, without quoting the file.
 */
export async function readConfig(): Promise<Config> {
  const { config } = await readFileConfig();
  const env = (name: string) => process.env[name]?.trim() || undefined;

  const ai = configSchema.shape.ai.safeParse(env('EVDNT_AI'));
  if (!ai.success) {
    throw new Error('EVDNT_AI has a value evdnt does not support yet. Set it to claude_code, or unset it.');
  }
  const url = env('DATABASE_URL');
  const token = env('DATABASE_AUTH_TOKEN');
  // The saved token belongs to the saved database, so it is never sent to another one.
  const isOtherDatabase = url !== undefined && url !== config.databaseUrl;
  return {
    ...config,
    ai: ai.data ?? config.ai,
    databaseUrl: url ?? config.databaseUrl,
    databaseAuthToken: token ?? (isOtherDatabase ? undefined : config.databaseAuthToken),
    password: env('EVDNT_PASSWORD') ?? config.password,
    // The page shows the saved database, not another one.
    dashboardUrl: isOtherDatabase ? undefined : config.dashboardUrl,
  };
}

async function readFileConfig(): Promise<{ raw: RawConfig; config: Config }> {
  const path = configPath();
  let content = '{}';
  try {
    content = (await readFile(path, 'utf8')).replace(/^\uFEFF/, '');
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== 'ENOENT') throw new Error(`${path} could not be read (${code}).`);
  }
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    const mistake = findJsonMistake(content) ?? 'unknown mistake';
    throw new Error(`${path} is not valid JSON. Fix ${mistake}.`);
  }
  const result = configSchema.safeParse(raw);
  if (!result.success) throw new Error(`${path} has a mistake:\n${z.prettifyError(result.error)}`);
  return { raw: raw as RawConfig, config: result.data };
}

/** Replaces config.json in one step, readable only by the owner. */
async function writeConfig(raw: RawConfig): Promise<void> {
  await mkdir(evdntHome(), { recursive: true, mode: 0o700 });
  // A link, such as into a dotfiles folder, stays a link.
  const path = await realpath(configPath()).catch(() => configPath());
  const draft = `${path}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await writeFile(draft, `${JSON.stringify(raw, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(draft, path);
  } catch (error) {
    await rm(draft, { force: true });
    throw error;
  }
}

/** Changes some settings and keeps the rest. `undefined` removes one. */
export async function updateConfig(
  changes: Partial<Pick<Config, 'databaseUrl' | 'databaseAuthToken' | 'dashboardUrl' | 'online'>>,
): Promise<void> {
  const { raw } = await readFileConfig();
  await writeConfig({ ...raw, ...changes });
}

/** Whether other users of this computer can read config.json. Windows has no such bits. */
export async function isConfigExposed(): Promise<boolean> {
  if (process.platform === 'win32') return false;
  const info = await stat(configPath()).catch(() => undefined);
  return info !== undefined && (info.mode & 0o077) !== 0;
}

/** For a file made by hand. */
export async function protectConfig(): Promise<void> {
  if (await isConfigExposed()) await chmod(configPath(), 0o600);
}

/** Adds an email the user commits with. Returns false if it was there already. */
export async function addEmail(address: string): Promise<boolean> {
  const email = address.trim();
  if (!/^[^\s\p{Cc}@<>]+@[^\s\p{Cc}@<>]+$/u.test(email)) {
    throw new Error('That is not an email address. Use: evdnt email me@example.com');
  }
  const { raw, config } = await readFileConfig();
  if (config.emails.some((e) => e.toLowerCase() === email.toLowerCase())) return false;
  await writeConfig({ ...raw, emails: [...config.emails, email] });
  return true;
}

/** Adds a Claude Code session folder, or gives a known one another label. */
export async function addFolder(
  path: string,
  label: string,
): Promise<'added' | 'relabeled' | 'unchanged'> {
  const name = label.trim();
  if (!name || /\p{Cc}/u.test(name)) throw new Error('The label cannot be empty. Use one such as work.');
  const folder = resolve(expandHome(path));
  if (!(await isFolder(folder))) throw new Error(`There is no folder ${folder}.`);
  if (!(await hasSessions(folder))) {
    const parent = dirname(folder);
    const hint =
      basename(folder) === 'projects' && (await hasSessions(parent))
        ? `Use the folder above it: evdnt folder ${shellPath(parent)} ${shellPath(name)}`
        : 'Use the folder that CLAUDE_CONFIG_DIR points to, after using Claude Code with it once.';
    throw new Error(`${folder} has no Claude Code sessions (no "projects" folder). ${hint}`);
  }

  const { raw } = await readFileConfig();
  // The list replaces the default folder, so that one has to be in it too.
  const isDefaultUsed = !raw.sources && (await hasSessions(expandHome(DEFAULT_SOURCE.path)));
  const sources = (raw.sources ?? (isDefaultUsed ? [DEFAULT_SOURCE] : [])) as Config['sources'];
  const index = await indexOfFolder(sources, folder);
  if (index === -1) {
    const added = { tool: 'claude_code', label: name, path: shortenHome(folder) };
    await writeConfig({ ...raw, sources: [...sources, added] });
    return 'added';
  }
  if (sources[index]!.label.trim() === name) return 'unchanged';
  await writeConfig({ ...raw, sources: sources.map((s, i) => (i === index ? { ...s, label: name } : s)) });
  return 'relabeled';
}

/** Saves the folders found by the first run, next to those already listed. */
export async function saveFolders(folders: SourceFolder[]): Promise<void> {
  const { raw } = await readFileConfig();
  const sources = [...((raw.sources ?? []) as Config['sources'])];
  const before = sources.length;
  for (const { label, path } of folders) {
    if ((await indexOfFolder(sources, path)) !== -1) continue;
    sources.push({ tool: 'claude_code', label, path: shortenHome(resolve(path)) });
  }
  if (sources.length > before) await writeConfig({ ...raw, sources });
}

/** Finds a Claude Code folder in a list, also when it is written differently or a symlink. */
export async function indexOfFolder(
  sources: { tool?: string; path: string }[],
  path: string,
): Promise<number> {
  const real = (p: string) => {
    const full = resolve(expandHome(p.trim()));
    return realpath(full).catch(() => full);
  };
  const wanted = await real(path);
  const paths = await Promise.all(sources.map((s) => real(s.path)));
  return sources.findIndex((s, i) => (s.tool ?? 'claude_code') === 'claude_code' && paths[i] === wanted);
}

const hasSessions = (folder: string) => isFolder(join(folder, 'projects'));

function isFolder(path: string): Promise<boolean> {
  return stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );
}
