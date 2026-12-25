import { stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import {
  addDays,
  captureSessions,
  ClaudeCodeSource,
  datesBetween,
  dayWindow,
  localDate,
  type SourceFolder,
} from './capture/index';
import { indexOfFolder, readConfig } from './config';
import { ProjectLocator } from './daily/projects';
import { FIRST_RUN_DAYS } from './daily/run';
import { defaultDatabaseFile } from './db/client';
import { evdntHome, expandHome } from './home';

/**
 * Whether evdnt has never saved anything on this laptop. config.json does not count, because
 * `evdnt folder` and `evdnt email` can make it before the first run.
 */
export async function isFirstRun(): Promise<boolean> {
  const files = [join(evdntHome(), 'machine'), defaultDatabaseFile()];
  const found = await Promise.all(files.map((file) => stat(file).then(() => true, () => false)));
  return !found.includes(true);
}

export interface FirstRunPreview {
  /** The folders with sessions: those in config.json, and CLAUDE_CONFIG_DIR. */
  folders: SourceFolder[];
  /** Where evdnt looked, when it found no folder. */
  searched: string[];
  days: number;
  projects: number;
  /** How many project days there are to summarize. */
  projectDays: number;
}

/** Looks at what a first run would read, without saving anything. */
export async function previewFirstRun(days = FIRST_RUN_DAYS): Promise<FirstRunPreview> {
  const config = await readConfig();
  const candidates = config.sources.filter((s) => s.tool === 'claude_code').map(({ label, path }) => ({ label, path }));
  const extra = await unlistedConfigDir(candidates);
  if (extra) candidates.push(extra);
  const source = new ClaudeCodeSource(candidates);
  const folders = await source.detect();

  const today = localDate(new Date());
  const first = addDays(today, 1 - days);
  const window = { start: dayWindow(first).start, end: dayWindow(today).end };
  const whole = await captureSessions([source], window);
  const dates = new Set(
    whole.projects.flatMap((p) => p.sessions).flatMap((s) => datesBetween(s.startedAt, s.endedAt)),
  );
  const locator = new ProjectLocator();
  const projects = new Set<string>();
  const projectDays = new Set<string>();
  for (const date of dates) {
    const capture = await captureSessions([source], dayWindow(date));
    for (const session of capture.projects.flatMap((p) => p.sessions)) {
      const { repoKey } = await locator.locate(session);
      projects.add(repoKey);
      projectDays.add(`${date} ${repoKey}`);
    }
  }
  return {
    folders,
    searched: candidates.map((c) => c.path),
    days,
    projects: projects.size,
    projectDays: projectDays.size,
  };
}

/** The folder in CLAUDE_CONFIG_DIR with a label made from its name, if it is not in the list. */
export async function unlistedConfigDir(
  sources: { tool?: string; path: string }[],
): Promise<SourceFolder | undefined> {
  const value = process.env.CLAUDE_CONFIG_DIR?.trim();
  if (!value) return undefined;
  const path = resolve(expandHome(value));
  if ((await indexOfFolder(sources, path)) !== -1) return undefined;
  // `~/.claude-work` and `~/work/.claude` both give `work`.
  const label = [basename(path), basename(dirname(path))]
    .map((name) => name.replace(/^\.?(?:claude[-_.]?)?/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '-'))
    .find((name) => /[\p{L}\p{N}]/u.test(name));
  return { label: label ?? 'work', path };
}
