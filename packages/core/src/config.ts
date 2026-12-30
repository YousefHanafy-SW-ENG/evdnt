import { randomBytes } from 'node:crypto';
import { chmod, mkdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import type { ConfiguredFolder, SessionTool, SourceFolder } from './capture/types';
import { evdntHome, expandHome, shellPath, shortenHome } from './home';
import { findJsonMistake } from './json-mistake';

const text = z.string().trim().min(1);

export const SESSION_TOOLS = ['claude_code', 'codex', 'antigravity', 'gemini_cli', 'cursor'] as const;
export const AI_PROVIDERS = ['claude_code', 'codex', 'antigravity'] as const;
export type AiProviderId = (typeof AI_PROVIDERS)[number];

export const DEFAULT_SOURCES: readonly ConfiguredFolder[] = [
  { tool: 'claude_code', label: 'personal', path: '~/.claude' },
  { tool: 'codex', label: 'personal', path: '~/.codex' },
  { tool: 'antigravity', label: 'cli', path: '~/.gemini/antigravity-cli' },
  { tool: 'antigravity', label: 'desktop', path: '~/.gemini/antigravity' },
];

/** Unknown fields are allowed here and kept when evdnt changes the file. */
const configSchema = z.object({
  /** The session folders to read, each with an account label. */
  sources: z
    .array(
      z.object({
        tool: z.enum(SESSION_TOOLS),
        label: text,
        path: text,
      }),
    )
    .min(1)
    .default([...DEFAULT_SOURCES]),
  /** Emails the user commits with, besides git's own user.email. */
  emails: z.array(text).default([]),
  /**
   * The main AI, which writes reports, months from commits and days with commits only. The
   * sessions of each tool are always written by that tool's own AI.
   */
  ai: z.enum(AI_PROVIDERS).optional(),
  /** Default session folders the user said no to, so evdnt does not ask about them again. */
  declinedFolders: z.array(text).default([]),
});

export type Config = z.infer<typeof configSchema> & {
  /** Whether `sources` was explicitly listed in config.json (as opposed to built-in defaults). */
  hasCustomSources?: boolean;
  /** Where `ai` comes from, when it is set. EVDNT_AI wins over config.json. */
  aiFrom?: 'env' | 'config';
};
type RawConfig = Record<string, unknown>;

export const configPath = () => join(evdntHome(), 'config.json');

/**
 * Reads config.json; EVDNT_AI overrides its `ai`. A missing file gives the defaults; a broken
 * one is an error that says where the mistake is, without quoting the file.
 */
export async function readConfig(): Promise<Config> {
  const { raw, config } = await readFileConfig();
  const ai = configSchema.shape.ai.safeParse(process.env.EVDNT_AI?.trim() || undefined);
  if (!ai.success) {
    throw new Error(
      `EVDNT_AI has a value evdnt does not support yet. Set it to ${AI_PROVIDERS.join(', ')}, or unset it.`,
    );
  }
  const aiFrom = ai.data ? 'env' : config.ai ? 'config' : undefined;
  return { ...config, ai: ai.data ?? config.ai, aiFrom, hasCustomSources: raw.sources !== undefined };
}

/** Saves the main AI in config.json. */
export async function setMainAi(id: AiProviderId): Promise<void> {
  const { raw } = await readFileConfig();
  await writeConfig({ ...raw, ai: id });
}

/**
 * Default folders of supported tools that exist on this laptop, but are not in a `sources` list the
 * user wrote, and were not declined before. Without such a list, all defaults are read already.
 */
export async function unlistedDefaultFolders(): Promise<ConfiguredFolder[]> {
  const { raw, config } = await readFileConfig();
  if (raw.sources === undefined) return [];
  const declined = await Promise.all(config.declinedFolders.map((p) => realFolder(p)));
  const found: ConfiguredFolder[] = [];
  for (const def of DEFAULT_SOURCES) {
    if ((await detectFolderTool(expandHome(def.path))) !== def.tool) continue;
    if ((await indexOfFolder(config.sources, def.path, def.tool)) !== -1) continue;
    if (declined.includes(await realFolder(def.path))) continue;
    found.push({ ...def });
  }
  return found;
}

/** Adds a default folder to the `sources` list, or remembers that the user does not want it. */
export async function answerDefaultFolder(folder: ConfiguredFolder, isWanted: boolean): Promise<void> {
  const { raw, config } = await readFileConfig();
  if (isWanted) {
    if ((await indexOfFolder(config.sources, folder.path, folder.tool)) !== -1) return;
    await writeConfig({ ...raw, sources: [...config.sources, { ...folder }] });
  } else {
    if (config.declinedFolders.includes(folder.path)) return;
    await writeConfig({ ...raw, declinedFolders: [...config.declinedFolders, folder.path] });
  }
}

async function realFolder(path: string): Promise<string> {
  const full = resolve(expandHome(path.trim()));
  return realpath(full).catch(() => full);
}

async function readFileConfig(): Promise<{ raw: RawConfig; config: z.infer<typeof configSchema> }> {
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

/** Identifies which supported AI tool owns a session folder, if any. */
export async function detectFolderTool(folder: string): Promise<'claude_code' | 'codex' | 'antigravity' | undefined> {
  if (await isFolder(join(folder, 'projects'))) return 'claude_code';
  if (await isFolder(join(folder, 'sessions'))) return 'codex';
  if ((await isFolder(join(folder, 'brain'))) || (await isFile(join(folder, 'conversation_summaries.db')))) {
    return 'antigravity';
  }
  return undefined;
}

/** Adds a Claude Code, Codex CLI or Antigravity session folder, or gives a known one another label. */
export async function addFolder(
  path: string,
  label: string,
): Promise<'added' | 'relabeled' | 'unchanged'> {
  const name = label.trim();
  if (!name || /\p{Cc}/u.test(name)) throw new Error('The label cannot be empty. Use one such as work.');
  const folder = resolve(expandHome(path));
  if (!(await isFolder(folder))) throw new Error(`There is no folder ${folder}.`);
  const tool = await detectFolderTool(folder);
  if (!tool) {
    const parent = dirname(folder);
    const sub = basename(folder);
    const parentTool = (sub === 'projects' || sub === 'sessions' || sub === 'brain')
      ? await detectFolderTool(parent)
      : undefined;
    const hint = parentTool
      ? `Use the folder above it: evdnt folder ${shellPath(parent)} ${shellPath(name)}`
      : 'Use a Claude Code folder (with "projects"), a Codex CLI folder (with "sessions"), or an Antigravity folder (with "brain").';
    throw new Error(`${folder} has no recognized AI sessions (no "projects", "sessions" or "brain" folder). ${hint}`);
  }

  const { raw } = await readFileConfig();
  // The list replaces the defaults, so any default folders that exist on this machine stay in it too.
  let sources: Config['sources'];
  if (raw.sources) {
    sources = raw.sources as Config['sources'];
  } else {
    const existingDefaults: Config['sources'] = [];
    for (const def of DEFAULT_SOURCES) {
      if (await detectFolderTool(expandHome(def.path))) existingDefaults.push({ ...def });
    }
    sources = existingDefaults;
  }
  const index = await indexOfFolder(sources, folder, tool);
  if (index === -1) {
    const added = { tool, label: name, path: shortenHome(folder) };
    await writeConfig({ ...raw, sources: [...sources, added] });
    return 'added';
  }
  if (sources[index]!.label.trim() === name) return 'unchanged';
  await writeConfig({ ...raw, sources: sources.map((s, i) => (i === index ? { ...s, label: name } : s)) });
  return 'relabeled';
}

/** Saves the folders found by the first run, next to those already listed. */
export async function saveFolders(folders: (SourceFolder & { tool?: SessionTool })[]): Promise<void> {
  const { raw } = await readFileConfig();
  const sources = [...((raw.sources ?? []) as Config['sources'])];
  const before = sources.length;
  for (const { tool = 'claude_code', label, path } of folders) {
    if ((await indexOfFolder(sources, path, tool)) !== -1) continue;
    sources.push({ tool, label, path: shortenHome(resolve(path)) });
  }
  if (sources.length > before) await writeConfig({ ...raw, sources });
}

/** Finds a session folder in a list, also when it is written differently or a symlink. */
export async function indexOfFolder(
  sources: { tool?: string; path: string }[],
  path: string,
  tool: SessionTool = 'claude_code',
): Promise<number> {
  const real = (p: string) => {
    const full = resolve(expandHome(p.trim()));
    return realpath(full).catch(() => full);
  };
  const wanted = await real(path);
  const paths = await Promise.all(sources.map((s) => real(s.path)));
  return sources.findIndex((s, i) => (s.tool ?? 'claude_code') === tool && paths[i] === wanted);
}

function isFolder(path: string): Promise<boolean> {
  return stat(path).then(
    (s) => s.isDirectory(),
    () => false,
  );
}

function isFile(path: string): Promise<boolean> {
  return stat(path).then(
    (s) => s.isFile(),
    () => false,
  );
}
