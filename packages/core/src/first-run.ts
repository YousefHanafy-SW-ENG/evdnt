import { stat } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { MAX_EXTRACT_BYTES, splitSessions } from './ai/index';
import {
  addDays,
  captureDays,
  createSources,
  dayWindow,
  localDate,
  SUPPORTED_CAPTURE_TOOLS,
  type CapturedSession,
  type ConfiguredFolder,
  type SourceFolder,
} from './capture/index';
import { indexOfFolder, readConfig } from './config';
import { groupByMonth, HISTORY_DAYS } from './daily/history';
import { commitKey, sessionKey } from './daily/inputs';
import { savedMachineName } from './daily/machine';
import { getMeta, listMeta, metaKeys, readDayKey } from './daily/meta';
import { listKnownRepos, ProjectLocator, type Place } from './daily/projects';
import { FIRST_RUN_DAYS, MERGE_DAYS } from './daily/run';
import { connectDatabase, defaultDatabaseFile } from './db/client';
import { commits, projects, sessions } from './db/schema';
import { readCommits, type Commit } from './git/index';
import { evdntHome, expandHome } from './home';
import { redact } from './redact/index';
import { periodEnd, periodStart, previousStart, REPORT_PERIODS } from './reports/periods';

/**
 * Whether evdnt has never saved anything on this laptop. config.json does not count, because
 * `evdnt folder` and `evdnt email` can make it before the first run.
 */
export async function isFirstRun(): Promise<boolean> {
  const files = [join(evdntHome(), 'machine'), defaultDatabaseFile()];
  const found = await Promise.all(files.map((file) => stat(file).then(() => true, () => false)));
  return !found.includes(true);
}

export interface Preview {
  /** The folders with sessions: those in config.json, plus CLAUDE_CONFIG_DIR and CODEX_HOME. */
  folders: ConfiguredFolder[];
  /** Where evdnt looked, when it found no folder. */
  searched: string[];
  /** The day of the oldest session that is still there. */
  oldestSession?: string;
  /** What is missing in the log for the last `days` days. */
  estimate(days: number): Estimate;
}

export interface Estimate {
  projects: number;
  /** Project days to summarize. */
  projectDays: number;
  /** Months of a project that have only commits. */
  months: number;
  /** About how often the AI is asked. */
  aiCalls: number;
}

/** What a log has already. Empty before the first run. */
interface Known {
  /** Set after the first run: from this day on, plain `evdnt` covers the days anyway. */
  lastRun?: string;
  /** Finished and unfinished project days, as `date:projectId`. */
  finished: Set<string>;
  unfinished: Set<string>;
  commits: Map<string, Set<string>>;
  repos: { folder: string; id: string }[];
  isHidden: (id: string) => boolean;
  /** The id of a saved project, or the address of a new one. */
  idOf: (place: Place, session: CapturedSession) => string;
}

/** Looks at what the log can still get from the last `days` days. Saves nothing. */
export async function previewHistory(days = HISTORY_DAYS): Promise<Preview> {
  const config = await readConfig();
  const candidates: ConfiguredFolder[] = config.sources
    .filter((s) => SUPPORTED_CAPTURE_TOOLS.has(s.tool))
    .map(({ tool, label, path }) => ({ tool, label, path }));
  const extraClaude = await unlistedConfigDir(candidates);
  if (extraClaude) candidates.push({ tool: 'claude_code', ...extraClaude });
  const extraCodex = await unlistedCodexHome(candidates);
  if (extraCodex) candidates.push({ tool: 'codex', ...extraCodex });
  const sources = createSources(candidates);
  const folders: ConfiguredFolder[] = [];
  for (const source of sources) {
    for (const folder of await source.detect()) {
      folders.push({ tool: source.tool, ...folder });
    }
  }
  const known = await readKnown(folders);

  const today = localDate(new Date());
  const window = { start: dayWindow(addDays(today, 1 - days)).start, end: dayWindow(today).end };
  const capture = await captureDays(sources, window);
  const locator = new ProjectLocator();
  /** AI calls for the summary of each project day, by project and date. */
  const planned = new Map<string, Map<string, number>>();
  const plan = (id: string, date: string, calls: number) => {
    if (known.lastRun && date >= known.lastRun) return;
    if (known.isHidden(id) || known.finished.has(`${date}:${id}`)) return;
    planned.set(id, (planned.get(id) ?? new Map()).set(date, calls));
  };
  const repos = new Map<string, Set<string>>();
  const addRepo = (id: string, folder: string) => repos.set(id, (repos.get(id) ?? new Set()).add(folder));
  for (const [date, sessions] of capture.days) {
    const texts = new Map<string, string[]>();
    for (const session of sessions) {
      const place = await locator.locate(session);
      const id = known.idOf(place, session);
      texts.set(id, [...(texts.get(id) ?? []), session.extract.text]);
      if (place.folder) addRepo(id, place.folder);
    }
    for (const [id, list] of texts) {
      const parts = splitSessions(list, MAX_EXTRACT_BYTES).length;
      plan(id, date, parts > 1 ? parts + 1 : 1);
    }
  }
  // Their sessions can be gone, but the text was saved.
  for (const key of known.unfinished) {
    const [date = '', id = ''] = key.split(':');
    if (!planned.get(id)?.has(date)) plan(id, date, 1);
  }

  for (const { folder, id } of known.repos) addRepo(id, folder);
  /** From days without a session. */
  const lonely = new Map<string, Commit[]>();
  const week = addDays(today, 1 - FIRST_RUN_DAYS);
  for (const [id, list] of repos) {
    if (known.isHidden(id)) continue;
    for (const folder of list) {
      // The run itself says what is wrong with a repo.
      const found = await readCommits(folder, window, config.emails).catch(() => undefined);
      for (const commit of found?.commits ?? []) {
        const date = localDate(commit.committedAt);
        const isKnown = known.commits.get(id)?.has(commitKey({ ...commit, message: redact(commit.message).text }));
        if (isKnown || known.finished.has(`${date}:${id}`) || planned.get(id)?.has(date)) continue;
        // In the newest week, a day with only commits is a day like any other.
        if (!known.lastRun && date >= week) plan(id, date, 1);
        else if (!known.lastRun || date < known.lastRun) lonely.set(id, [...(lonely.get(id) ?? []), commit]);
      }
    }
  }

  return {
    folders,
    searched: candidates.map((c) => c.path),
    oldestSession: [...capture.days.keys()].sort()[0],
    estimate(count) {
      const first = addDays(today, 1 - count);
      const projects = new Set<string>();
      const allDates = new Set<string>();
      let [projectDays, months, aiCalls] = [0, 0, 0];
      for (const [id, calls] of planned) {
        // A day is compared with the entries of the days around it that are written already.
        const near = [...known.finished].filter((key) => key.endsWith(`:${id}`)).map((key) => key.split(':')[0]!);
        for (const date of [...calls.keys()].sort().reverse()) {
          if (date < first) continue;
          const isCompared = near.some((d) => d >= addDays(date, -MERGE_DAYS) && d <= addDays(date, MERGE_DAYS));
          near.push(date);
          projects.add(id);
          allDates.add(date);
          projectDays++;
          aiCalls += calls.get(date)! + (isCompared ? 1 : 0);
        }
      }
      for (const [id, list] of lonely) {
        const found = groupByMonth(list, (date) => date >= first);
        if (found.size > 0) projects.add(id);
        months += found.size;
        aiCalls += found.size;
        for (const commit of [...found.values()].flat()) allDates.add(localDate(commit.committedAt));
      }
      for (const period of REPORT_PERIODS) {
        const target = { period, start: previousStart({ period, start: periodStart(period, today) }) };
        const end = periodEnd(target);
        if ([...allDates].some((date) => date >= target.start && date <= end)) aiCalls++;
      }
      return { projects: projects.size, projectDays, months, aiCalls };
    },
  };
}

async function readKnown(folders: SourceFolder[]): Promise<Known> {
  const empty: Known = {
    finished: new Set(),
    unfinished: new Set(),
    commits: new Map(),
    repos: [],
    isHidden: () => false,
    idOf: (place) => place.repoKey,
  };
  const machine = await savedMachineName();
  const isThere = await stat(defaultDatabaseFile()).then(() => true, () => false);
  if (!machine || !isThere) return empty;

  const db = connectDatabase();
  try {
    const tables = await db.$client.execute("select name from sqlite_master where type = 'table' and name = 'meta'");
    if (tables.rows.length === 0) return empty;
    // By `date:projectId`. A day counts as unfinished while one of its parts is.
    const keysOf = async (prefix: string) =>
      new Set(
        [...(await listMeta(db, prefix)).keys()].map((key) => {
          const { date, projectId } = readDayKey(key);
          return `${date}:${projectId}`;
        }),
      );
    const unfinished = await keysOf('unfinished:');
    const finished = await keysOf('saved:');
    for (const key of unfinished) finished.delete(key);

    const runs = await Promise.all(folders.map((f) => getMeta(db, metaKeys.lastRun(machine, f.path))));
    const lastRun = runs.filter((run) => run !== undefined).map((run) => localDate(new Date(run))).sort()[0];
    const rows = await db.select().from(projects);
    const hidden = new Set(rows.filter((p) => p.hidden).map((p) => p.id));
    const byAddress = new Map(rows.map((p) => [p.repoKey, p.id]));
    const repos = (await listKnownRepos(db)).map(({ folder, project }) => ({ folder, id: project.id }));
    const byFolder = new Map(repos.map(({ folder, id }) => [folder, id]));
    const savedSessions = await db
      .select({ source: sessions.source, externalId: sessions.externalId, projectId: sessions.projectId })
      .from(sessions);
    const bySession = new Map(savedSessions.map((s) => [sessionKey(s), s.projectId]));
    const commitsById = new Map<string, Set<string>>();
    for (const commit of await db.select().from(commits)) {
      const { projectId } = commit;
      commitsById.set(projectId, (commitsById.get(projectId) ?? new Set()).add(commitKey(commit)));
    }
    return {
      lastRun,
      finished,
      unfinished,
      commits: commitsById,
      repos,
      isHidden: (id) => hidden.has(id),
      idOf: (place, session) =>
        (place.isGone ? bySession.get(sessionKey(session)) : byFolder.get(place.root ?? '')) ??
        byAddress.get(place.repoKey) ??
        place.repoKey,
    };
  } finally {
    db.$client.close();
  }
}

/** The folder in CLAUDE_CONFIG_DIR with a label made from its name, if it is not in the list. */
export async function unlistedConfigDir(
  sources: { tool?: string; path: string }[],
): Promise<SourceFolder | undefined> {
  const value = process.env.CLAUDE_CONFIG_DIR?.trim();
  if (!value) return undefined;
  const path = resolve(expandHome(value));
  if ((await indexOfFolder(sources, path, 'claude_code')) !== -1) return undefined;
  // `~/.claude-work` and `~/work/.claude` both give `work`.
  const label = [basename(path), basename(dirname(path))]
    .map((name) => name.replace(/^\.?(?:claude[-_.]?)?/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '-'))
    .find((name) => /[\p{L}\p{N}]/u.test(name));
  return { label: label ?? 'work', path };
}

/** The folder in CODEX_HOME with a label made from its name, if it is not in the list. */
export async function unlistedCodexHome(
  sources: { tool?: string; path: string }[],
): Promise<SourceFolder | undefined> {
  const value = process.env.CODEX_HOME?.trim();
  if (!value) return undefined;
  const path = resolve(expandHome(value));
  if ((await indexOfFolder(sources, path, 'codex')) !== -1) return undefined;
  const label = [basename(path), basename(dirname(path))]
    .map((name) => name.replace(/^\.?(?:codex[-_.]?)?/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '-'))
    .find((name) => /[\p{L}\p{N}]/u.test(name));
  return { label: label ?? 'work', path };
}
