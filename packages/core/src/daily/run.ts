import { eq } from 'drizzle-orm';
import { matchItems, summarizeDay, type AiProvider, type FailureCause, type SummaryResult } from '../ai/index';
import {
  addDays,
  captureSessions,
  ClaudeCodeSource,
  datesBetween,
  dayWindow,
  localDate,
  type CapturedSession,
} from '../capture/index';
import { protectConfig, readConfig, type Config } from '../config';
import { openDatabase, type Database } from '../db/client';
import { projects } from '../db/schema';
import {
  findUnlistedEmails,
  GitError,
  readCommits,
  unlistedEmailHint,
  type Commit,
} from '../git/index';
import { expandHome } from '../home';
import { redact } from '../redact/index';
import { findChangedDays, type DayInput, type SessionOfDay } from './inputs';
import { itemsBeforeDay, toText } from './items';
import { acquireRunLock } from './lock';
import { machineName } from './machine';
import { getMeta, listMeta, metaKeys, setMeta } from './meta';
import { writeDueReports, type ReportEvent } from '../reports/due';
import { ProjectFinder } from './projects';
import { oneLine, reasonOf } from './reason';
import { saveDay, type DayText, type SavedItem } from './save';

/** Days covered when there is no last run. */
export const FIRST_RUN_DAYS = 7;
/** Entries this close to a day are compared with its new entries. */
const MERGE_DAYS = 30;

export type DailyEvent =
  | { type: 'progress'; text: string }
  | { type: 'warning'; text: string }
  /** One project day was saved. `unfinished` says why it has no new text. */
  | { type: 'day'; date: string; project: string; items: SavedItem[]; unfinished?: string }
  | ReportEvent;

export interface DailyOptions {
  provider: AiProvider;
  /** Covers this many past days, today included, instead of the days since the last run. */
  days?: number;
  onEvent?: (event: DailyEvent) => void;
}

export interface DailyResult {
  finished: number;
  unfinished: number;
  /** Reports written in this run. */
  reports: number;
  /** Why the AI could not be asked at all, or not anymore. */
  aiProblem?: FailureCause;
}

/** Everything plain `evdnt` does, up to opening the dashboard. */
export async function runDaily(options: DailyOptions): Promise<DailyResult> {
  const release = await acquireRunLock();
  try {
    const config = await readConfig();
    await protectConfig();
    const machine = await machineName();
    const db = await openDatabase();
    try {
      return await run(db, { ...options, ...config, machine });
    } finally {
      db.$client.close();
    }
  } finally {
    release();
  }
}

type RunOptions = DailyOptions & Config & { machine: string };

async function run(db: Database, options: RunOptions): Promise<DailyResult> {
  const { provider, machine, onEvent = () => {} } = options;
  const startedAt = new Date();
  const today = localDate(startedAt);
  const progress = (text: string) => onEvent({ type: 'progress', text });
  const warned = new Set<string>();
  const warn = (text: string) => {
    if (!warned.has(text)) onEvent({ type: 'warning', text });
    warned.add(text);
  };
  /** Something could not be read, so these days must be read again. */
  let isIncomplete = false;
  const warnUnread = (text: string) => {
    isIncomplete = true;
    warn(text);
  };

  progress('Reading sessions');
  for (const { tool } of options.sources) {
    if (tool !== 'claude_code') warn(`Skipped ${tool} in config.json: evdnt cannot read it yet.`);
  }
  const claudeCode = new ClaudeCodeSource(options.sources.filter((s) => s.tool === 'claude_code'));
  const folders = await claudeCode.detect();
  const found = new Set(folders.map((f) => f.path));
  const missing = options.sources.filter(
    (s) => s.tool === 'claude_code' && !found.has(expandHome(s.path)),
  );
  if (missing.length > 0) {
    warn(`No Claude Code sessions found in ${missing.map((s) => s.path).join(', ')}.`);
  }

  // Which days?
  const lastRuns = await Promise.all(
    folders.map((f) => getMeta(db, metaKeys.lastRun(machine, f.path))),
  );
  const starts = lastRuns.map((value) =>
    value ? localDate(new Date(value)) : addDays(today, 1 - FIRST_RUN_DAYS),
  );
  const neededStart = starts.sort()[0] ?? today;
  const start = options.days ? addDays(today, 1 - options.days) : neededStart;
  const unfinishedDates = [...(await listMeta(db, 'unfinished:')).keys()].map((k) => k.split(':')[1]!);
  const isWanted = (date: string) =>
    (date >= start && date <= today) || unfinishedDates.includes(date);
  const firstDate = [start, ...unfinishedDates].sort()[0]!;
  const wholeWindow = { start: dayWindow(firstDate).start, end: dayWindow(today).end };

  // Read the sessions of each day. The first look only finds out which days have any.
  const whole = await captureSessions([claudeCode], wholeWindow);
  for (const path of whole.unreadable) warnUnread(`Skipped, could not read: ${path}`);
  if (whole.brokenLines > 0) warn(`Skipped ${whole.brokenLines} broken lines in session files.`);
  const activeDates = new Set(unfinishedDates);
  for (const { startedAt: from, endedAt: to } of whole.projects.flatMap((p) => p.sessions)) {
    datesBetween(from, to).filter(isWanted).forEach((date) => activeDates.add(date));
  }
  const finder = new ProjectFinder(db, warnUnread, ({ name }) =>
    warn(`${name} was listed as two projects. They are the same repo, so evdnt joined them.`),
  );
  const capturesByDate = new Map<string, CapturedSession[]>();
  for (const date of activeDates) {
    const capture = await captureSessions([claudeCode], dayWindow(date));
    for (const path of capture.unreadable) warnUnread(`Skipped, could not read: ${path}`);
    const list = capture.projects.flatMap((p) => p.sessions);
    // All of them first, because each one can join two projects.
    for (const session of list) await finder.find(session);
    capturesByDate.set(date, list);
  }
  const sessionsByDate = new Map<string, SessionOfDay[]>();
  for (const [date, captured] of capturesByDate) {
    const list: SessionOfDay[] = [];
    for (const session of captured) {
      const project = await finder.find(session);
      const text = project.hidden ? '' : redact(session.extract.text).text;
      list.push({ project, session, text });
    }
    sessionsByDate.set(date, list);
  }

  progress('Reading git commits');
  const visibleRows = await db.select().from(projects).where(eq(projects.hidden, false));
  const visible = new Map(visibleRows.map((p) => [p.id, p]));
  const commitsByProject = new Map<string, Commit[]>();
  const unlistedEmails = new Set<string>();
  for (const [projectId, repoFolders] of finder.folders) {
    if (!visible.has(projectId)) continue;
    const list: Commit[] = [];
    for (const folder of repoFolders) {
      try {
        const repo = await readCommits(folder, wholeWindow, options.emails);
        if (repo?.warning) warnUnread(repo.warning);
        list.push(...(repo?.commits ?? []));
        const unlisted = await findUnlistedEmails(folder, wholeWindow, options.emails);
        unlisted.forEach((email) => unlistedEmails.add(email));
      } catch (error) {
        if (!(error instanceof GitError)) throw error;
        warnUnread(error.message);
      }
    }
    commitsByProject.set(
      projectId,
      list.map((commit) => ({ ...commit, message: redact(commit.message).text })),
    );
  }

  // Oldest first, so that later days can continue the entries of earlier ones.
  const dates = new Set(activeDates);
  for (const { committedAt } of [...commitsByProject.values()].flat()) {
    if (isWanted(localDate(committedAt))) dates.add(localDate(committedAt));
  }
  const inputs: DayInput[] = [];
  for (const date of [...dates].sort()) {
    const captured = sessionsByDate.get(date) ?? [];
    inputs.push(...(await findChangedDays(db, date, captured, commitsByProject, visible)));
  }

  const result: DailyResult = { finished: 0, unfinished: 0, reports: 0 };
  /** Set when asking the AI again is pointless in this run. */
  let stopped: string | undefined;
  for (const [i, input] of inputs.entries()) {
    const { project, date } = input;
    const day = { type: 'day', date, project: project.name } as const;
    const step = `${project.name}, ${date} (${i + 1} of ${inputs.length})`;
    try {
      const written = stopped
        ? { unfinished: stopped }
        : await writeText(db, provider, input, (what) => progress(`${step}: ${what}`));
      if ('stop' in written && written.stop) {
        stopped = written.unfinished;
        result.aiProblem = written.stop;
      }
      const items = await saveDay(db, input, written, machine);
      if ('unfinished' in written) {
        result.unfinished++;
        onEvent({ ...day, items: [], unfinished: written.unfinished });
      } else {
        result.finished++;
        if (input.sessions.length + input.commits.length > 0) onEvent({ ...day, items });
      }
    } catch (error) {
      // Nothing of this day was saved. If even the mark cannot be saved, the database is gone.
      const reason = reasonOf(error);
      await setMeta(db, metaKeys.unfinished(date, project.id), reason);
      result.unfinished++;
      onEvent({ ...day, items: [], unfinished: reason });
    }
  }

  // After the days, because reports are made from them.
  if (!stopped) {
    result.reports = await writeDueReports(db, provider, { today, isComplete: !isIncomplete, onEvent });
  }

  // `--days 2` after a week away must not hide the days before it from the next run.
  if (!isIncomplete && start <= neededStart) {
    for (const { path } of folders) {
      await setMeta(db, metaKeys.lastRun(machine, path), startedAt.toISOString());
    }
  }
  // Last, so that it is not lost between the entries.
  for (const email of unlistedEmails) {
    const line = unlistedEmailHint(email).join(' ');
    warn(line[0]!.toUpperCase() + line.slice(1));
  }
  return result;
}

/** `stop` is set when asking the AI again is pointless in this run. */
type Written = { text: DayText } | { unfinished: string; stop?: FailureCause };

/** The AI part of one project day: a summary, then a comparison with recent entries. */
async function writeText(
  db: Database,
  provider: AiProvider,
  input: DayInput,
  progress: (what: string) => void,
): Promise<Written> {
  const { project, date, sessions, commits } = input;
  if (sessions.length === 0 && commits.length === 0) {
    return { text: { summary: '', items: [], matches: [] } };
  }
  progress('writing the summary');
  const summary = await summarizeDay(provider, { project: project.name, sessions, commits });
  if (summary.status !== 'ok') return failed(summary);
  const { items } = summary.data;

  const { kept } = await itemsBeforeDay(db, project.id, date);
  // New work that is added to a hidden entry would be hidden too, and nobody would notice.
  const recent = kept.filter(
    (item) =>
      !item.hidden &&
      item.lastDate >= addDays(date, -MERGE_DAYS) && item.firstDate <= addDays(date, MERGE_DAYS),
  );
  if (items.length === 0 || recent.length === 0) return { text: { ...summary.data, matches: [] } };

  progress('comparing with earlier entries');
  const existing = recent.map((item) => ({
    text: toText(item),
    firstDate: item.firstDate,
    lastDate: item.lastDate,
  }));
  const found = await matchItems(provider, { project: project.name, date, items }, existing);
  if (found.status !== 'ok') return failed(found);
  const matches = found.data.map((m) => ({ ...m, itemId: recent[m.existing]!.id }));
  return { text: { ...summary.data, matches } };
}

function failed(result: Exclude<SummaryResult<unknown>, { status: 'ok' }>): Written {
  const cause = result.status === 'unavailable' ? result.cause : undefined;
  const isFinal = cause && ['usage_limit', 'not_signed_in', 'not_installed'].includes(cause);
  return { unfinished: oneLine(result.reason), stop: isFinal ? cause : undefined };
}
