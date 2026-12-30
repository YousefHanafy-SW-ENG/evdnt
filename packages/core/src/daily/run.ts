import { eq } from 'drizzle-orm';
import {
  matchItems,
  singleAi,
  summarizeDay,
  type AiProvider,
  type AiSetup,
  type FailureCause,
  type SummaryResult,
} from '../ai/index';
import {
  addDays,
  captureDays,
  createSources,
  dayWindow,
  localDate,
  SUPPORTED_CAPTURE_TOOLS,
  TOOL_NAMES,
  type ConfiguredFolder,
} from '../capture/index';
import { protectConfig, readConfig, type Config } from '../config';
import { openDatabase, type Database } from '../db/client';
import { commits as commitsTable, projects, workItems } from '../db/schema';
import {
  findUnlistedEmails,
  GitError,
  readCommits,
  unlistedEmailHint,
  type Commit,
} from '../git/index';
import { expandHome } from '../home';
import { redact } from '../redact/index';
import {
  clearOlderWork,
  getHistory,
  groupByMonth,
  HISTORY_DAYS,
  markOlderWork,
  setHistory,
  writeMonth,
  type CommitMonth,
  type History,
} from './history';
import { commitKey, findChangedDays, type DayInput, type DayPart, type SessionOfDay } from './inputs';
import { isTouched, itemsBeforeDay, toText } from './items';
import { acquireRunLock } from './lock';
import { machineName } from './machine';
import { getMeta, listMeta, metaKeys, readDayKey, setMeta } from './meta';
import { writeDueReports, type ReportEvent } from '../reports/due';
import { ProjectFinder } from './projects';
import { oneLine, reasonOf } from './reason';
import { saveDay, saveMonth, type DayText, type SavedItem } from './save';

/** The newest days. They come first, and without a last run they are what a run covers. */
export const FIRST_RUN_DAYS = 7;
/** Entries this close to a day are compared with its new entries. */
export const MERGE_DAYS = 30;
/** Shown for a day that is saved but not written yet. */
const WAITING = 'evdnt writes the newest days first and has not reached this one.';

export type DailyEvent =
  | { type: 'progress'; text: string }
  | { type: 'warning'; text: string }
  /**
   * One part of a project day was saved. `unfinished` says why it has no new text. `tool` names the
   * tool whose sessions it is, and is not set for a day with commits only. `waiting` is set when its
   * AI had stopped before, which a warning has said once already.
   */
  | {
      type: 'day';
      date: string;
      project: string;
      items: SavedItem[];
      unfinished?: string;
      tool?: string;
      waiting?: boolean;
    }
  /** One month of a project was written from its commits. `unfinished` says why not. */
  | { type: 'month'; month: string; project: string; items: SavedItem[]; unfinished?: string }
  /** The newest week is saved, and the run goes on with older days. */
  | { type: 'ready' }
  | ReportEvent;

export interface DailyOptions {
  /** Which AI writes what. */
  setup?: AiSetup;
  /** One AI for everything, as in tests. Used when `setup` is not given. */
  provider?: AiProvider;
  /** Covers this many past days, today included, instead of the days since the last run. */
  days?: number;
  /** The answer to how far back the log should go, in days. Remembered, and only used once. */
  history?: number;
  onEvent?: (event: DailyEvent) => void;
}

export interface DailyResult {
  finished: number;
  unfinished: number;
  /** Months written from commits only. */
  months: number;
  /** Older project days and months left for the next run. */
  waiting: number;
  /** Reports written in this run. */
  reports: number;
  /** Why no AI could be asked at all, or not anymore. Not set while another AI could still write. */
  aiProblem?: FailureCause;
  /** Each AI that stopped in this run, with why. */
  stopped: { name: string; reason: string; cause: FailureCause }[];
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
  const { machine, onEvent = () => {} } = options;
  const setup = options.setup ?? (options.provider ? singleAi(options.provider) : undefined);
  if (!setup) throw new Error('runDaily needs an AI setup.');
  const writerOf = (part: DayPart) => (part === 'commits' ? setup.main : setup.writer(part));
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
    if (!SUPPORTED_CAPTURE_TOOLS.has(tool)) warn(`Skipped ${tool} in config.json: evdnt cannot read it yet.`);
  }
  const sources = createSources(options.sources);
  const folders: ConfiguredFolder[] = [];
  for (const source of sources) {
    for (const folder of await source.detect()) {
      folders.push({ tool: source.tool, ...folder });
    }
  }
  const found = new Set(folders.map((f) => `${f.tool}:${f.path}`));
  if (options.hasCustomSources) {
    const missingByTool = new Map<ConfiguredFolder['tool'], string[]>();
    for (const s of options.sources) {
      if (!SUPPORTED_CAPTURE_TOOLS.has(s.tool)) continue;
      if (!found.has(`${s.tool}:${expandHome(s.path)}`)) {
        missingByTool.set(s.tool, [...(missingByTool.get(s.tool) ?? []), s.path]);
      }
    }
    for (const [tool, paths] of missingByTool) {
      warn(`No ${TOOL_NAMES[tool]} sessions found in ${paths.join(', ')}.`);
    }
  } else if (folders.length === 0) {
    const searched = options.sources.filter((s) => SUPPORTED_CAPTURE_TOOLS.has(s.tool)).map((s) => s.path);
    warn(`No sessions found in ${searched.join(', ')}.`);
  }

  // Which days?
  const lastRuns = await Promise.all(
    folders.map((f) => getMeta(db, metaKeys.lastRun(machine, f.path))),
  );
  const saved = await getHistory(db, machine);
  const window = chooseDays(today, lastRuns, saved, options);
  const { start, neededStart, recentStart, oldStart, history } = window;
  // Remembered before the work starts, so that a run that is stopped is never asked for again.
  if (history && JSON.stringify(history) !== JSON.stringify(saved)) await setHistory(db, machine, history);
  const unfinishedDates = new Set([...(await listMeta(db, 'unfinished:')).keys()].map((k) => k.split(':')[1]!));
  const firstDate = [start, ...(oldStart ? [oldStart] : []), ...unfinishedDates].sort()[0]!;
  const isWanted = (date: string) =>
    (date >= (oldStart ?? start) && date <= today) || unfinishedDates.has(date);
  /** Before evdnt was used, or gone over again with `--days`. */
  const isOld = (date: string) =>
    date < recentStart &&
    ((oldStart !== undefined && date >= oldStart) ||
      (history !== undefined && date >= history.from && date <= history.to));
  const wholeWindow = { start: dayWindow(firstDate).start, end: dayWindow(today).end };

  const capture = await captureDays(sources, wholeWindow);
  for (const path of capture.unreadable) warnUnread(`Skipped, could not read: ${path}`);
  if (capture.brokenLines > 0) warn(`Skipped ${capture.brokenLines} broken lines in session files.`);
  const activeDates = new Set([...unfinishedDates, ...[...capture.days.keys()].filter(isWanted)]);
  const finder = new ProjectFinder(db, warnUnread, ({ name }) =>
    warn(`${name} was listed as two projects. They are the same repo, so evdnt joined them.`),
  );
  const capturedDays = [...activeDates].sort().map((date) => [date, capture.days.get(date) ?? []] as const);
  // All of them first, because each one can join two projects.
  for (const session of capturedDays.flatMap(([, list]) => list)) await finder.find(session);
  const sessionsByDate = new Map<string, SessionOfDay[]>();
  for (const [date, captured] of capturedDays) {
    const list: SessionOfDay[] = [];
    for (const session of captured) {
      const project = await finder.find(session);
      const text = project.hidden ? '' : redact(session.extract.text).text;
      list.push({ project, session, text });
    }
    sessionsByDate.set(date, list);
  }

  progress('Reading git commits');
  if (oldStart) await finder.addKnownFolders();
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

  const dates = new Set(activeDates);
  for (const { committedAt } of [...commitsByProject.values()].flat()) {
    if (isWanted(localDate(committedAt))) dates.add(localDate(committedAt));
  }
  // The new days are written oldest first, so that later days can continue the entries of earlier ones.
  const recent: DayInput[] = [];
  const old: DayInput[] = [];
  for (const date of [...dates].sort()) {
    const captured = sessionsByDate.get(date) ?? [];
    for (const input of await findChangedDays(db, date, captured, commitsByProject, visible)) {
      if (!isOld(date)) {
        recent.push(input);
        continue;
      }
      const isNew = input.savedHash === undefined;
      // A saved day is only written again for `--days`. New days with only commits become months.
      const isDue = input.isUnfinished || (isNew ? input.sessions.length > 0 : options.days !== undefined);
      if (isDue) old.push({ ...input, isBackfill: isNew });
    }
  }
  const months: CommitMonth[] = [];
  if (oldStart) {
    const logged = new Set([
      ...[...(await listMeta(db, 'saved:')).keys(), ...(await listMeta(db, 'unfinished:')).keys()].map((key) => {
        const { date, projectId } = readDayKey(key);
        return `${date}:${projectId}`;
      }),
      ...old.map(({ date, project }) => `${date}:${project.id}`),
    ]);
    for (const [projectId, list] of commitsByProject) {
      const rows = await db.select().from(commitsTable).where(eq(commitsTable.projectId, projectId));
      const known = new Set(rows.map(commitKey));
      const isLeft = (date: string) => date >= oldStart && date < recentStart && !logged.has(`${date}:${projectId}`);
      const left = groupByMonth(list.filter((c) => !known.has(commitKey(c))), isLeft);
      for (const [month, commits] of left) months.push({ project: visible.get(projectId)!, month, commits });
    }
  }
  // Newest first. A month comes after its own days, so that it does not tell their work again.
  const older: OldJob[] = [
    ...old.map((input) => ({ date: input.date, input })),
    ...months.map((month) => ({ date: `${month.month}-00`, month })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const result: DailyResult = { finished: 0, unfinished: 0, months: 0, waiting: 0, reports: 0, stopped: [] };
  /** For each AI that stopped, why. Asking it again is pointless in this run; the others go on. */
  const stoppedAis = new Map<AiProvider, string>();
  const usedAis = new Set<AiProvider>();
  const total = recent.length + older.length;
  let position = 0;
  const stepOf = (name: string, when: string) => `${name}, ${when} (${++position} of ${total})`;
  const stopFor = (ai: AiProvider, reason: string, cause: FailureCause) => {
    stoppedAis.set(ai, reason);
    result.stopped.push({ name: ai.name, reason, cause });
    warn(`${ai.name} stopped: ${reason} What it writes waits for the next run; the other AI tools go on.`);
  };
  /** Why this part cannot be written in this run, if so. */
  const blockerOf = (part: DayPart): { reason: string; waiting?: boolean } | undefined => {
    const ai = writerOf(part);
    if (!ai) {
      if (part === 'commits') return { reason: setup.mainMissing ?? 'There is no main AI.' };
      return { reason: `evdnt cannot write with ${TOOL_NAMES[part]} yet.` };
    }
    const reason = stoppedAis.get(ai);
    return reason ? { reason, waiting: true } : undefined;
  };
  if (setup.mainMissing) {
    warn(`${setup.mainMissing} Reports, months from commits and days with only commits wait until then.`);
  }
  const runDay = async (input: DayInput) => {
    const { project, date, part } = input;
    const day = {
      type: 'day',
      date,
      project: project.name,
      ...(part === 'commits' ? {} : { tool: TOOL_NAMES[part] }),
    } as const;
    const step = stepOf(project.name, date);
    try {
      const blocker = blockerOf(part);
      const ai = writerOf(part);
      if (ai && !blocker) usedAis.add(ai);
      const written: Written = blocker
        ? { unfinished: blocker.reason }
        : await writeText(db, ai!, input, (what) => progress(`${step}: ${what}`));
      if ('stop' in written && written.stop) stopFor(ai!, written.unfinished, written.stop);
      const items = await saveDay(db, input, written, machine);
      if ('unfinished' in written) {
        result.unfinished++;
        // The warning of the AI that stopped is the one line about it.
        const isWaiting = blocker?.waiting || ('stop' in written && written.stop !== undefined);
        onEvent({ ...day, items: [], unfinished: written.unfinished, ...(isWaiting ? { waiting: true } : {}) });
      } else {
        result.finished++;
        if (input.sessions.length + input.commits.length > 0) onEvent({ ...day, items });
      }
    } catch (error) {
      // Nothing of this day was saved. If even the mark cannot be saved, the database is gone.
      const reason = reasonOf(error);
      await setMeta(db, metaKeys.unfinished(date, project.id, part), reason);
      result.unfinished++;
      onEvent({ ...day, items: [], unfinished: reason });
    }
  };
  let areMonthsDone = true;
  const runMonth = async (month: CommitMonth) => {
    const event = { type: 'month', month: month.month, project: month.project.name } as const;
    progress(`${stepOf(month.project.name, month.month)}: writing from commits`);
    let unfinished: string;
    const main = setup.main;
    try {
      const blocker = blockerOf('commits');
      if (blocker || !main) throw new Error(blocker?.reason ?? 'There is no main AI.');
      usedAis.add(main);
      const reply = await writeMonth(db, main, month);
      if (reply.status === 'ok') {
        const items = await saveMonth(db, month, reply.data);
        result.months++;
        onEvent({ ...event, items });
        return;
      }
      const failure = failed(reply);
      unfinished = failure.unfinished;
      if (failure.stop) stopFor(main, unfinished, failure.stop);
    } catch (error) {
      unfinished = reasonOf(error);
    }
    areMonthsDone = false;
    result.waiting++;
    onEvent({ ...event, items: [], unfinished });
  };

  // Claude Code can delete the oldest sessions before their turn comes, for example when this run
  // is stopped and the next one is days later. So their text is saved first.
  const unsaved = old.filter((input) => input.isBackfill && !input.isUnfinished);
  if (unsaved.length > 0) progress('Saving the sessions of older days');
  for (const input of unsaved) {
    try {
      await saveDay(db, input, { unfinished: WAITING }, machine);
    } catch {
      // Tried again, and reported, when it is written.
    }
  }

  for (const input of recent) await runDay(input);

  // `--days 2` after a week away must not hide the days before it from the next run.
  if (!isIncomplete && start <= neededStart) {
    for (const { path } of folders) {
      await setMeta(db, metaKeys.lastRun(machine, path), startedAt.toISOString());
    }
  }
  const writeReports = async (waitingSince?: string) => {
    // After the days, because reports are made from them.
    const main = setup.main;
    if (!main || stoppedAis.has(main)) return;
    const due = { today, isComplete: !isIncomplete, waitingSince, onEvent };
    usedAis.add(main);
    result.reports += await writeDueReports(db, main, due);
  };
  // Someone who stops the older days every evening still gets the reports of newer weeks.
  const lastDays = older.map(({ date, month }) => (month ? `${month.month}-31` : date)).sort();
  if (lastDays.length > 0) await writeReports(lastDays.at(-1));

  // With a log, there is something to look at now. Without one, first write a week of it.
  const [anyItem] = await db.select({ id: workItems.id }).from(workItems).limit(1);
  const readyBefore = anyItem || lastDays.length === 0 ? recentStart : addDays(lastDays.at(-1)!, -6);
  let isReady = false;
  for (const { date, input, month } of older) {
    const blocker = blockerOf(input ? input.part : 'commits');
    // The open dashboard shows this, and looks for new entries while it is there.
    if (!blocker) await markOlderWork(db, machine);
    if (!isReady && !blocker && date < readyBefore) {
      isReady = true;
      onEvent({ type: 'ready' });
    }
    if (blocker && !input) {
      result.waiting++;
      areMonthsDone = false;
    } else if (blocker && input?.isBackfill) {
      // Its sessions are saved already. One line for all of these is enough.
      result.waiting++;
      await setMeta(db, metaKeys.unfinished(input.date, input.project.id, input.part), blocker.reason);
    } else if (input) await runDay(input);
    else await runMonth(month);
  }
  await clearOlderWork(db, machine);
  await writeReports();

  // Only when no AI that was asked could go on: then the run saved stats only.
  const lastStop = result.stopped.at(-1);
  if (lastStop && [...usedAis].every((used) => stoppedAis.has(used))) result.aiProblem = lastStop.cause;

  const isAllRead = !isIncomplete && areMonthsDone && oldStart !== undefined;
  if (history && !history.isDone && isAllRead && oldStart <= history.from) {
    await setHistory(db, machine, { ...history, isDone: true });
  }
  // Last, so that it is not lost between the entries.
  for (const email of unlistedEmails) {
    const line = unlistedEmailHint(email).join(' ');
    warn(line[0]!.toUpperCase() + line.slice(1));
  }
  return result;
}

type OldJob =
  | { date: string; input: DayInput; month?: undefined }
  | { date: string; input?: undefined; month: CommitMonth };

/** Which days a run covers, and in what order. All are the first day of a range. */
interface Days {
  start: string;
  /** Where a run has to start to leave no gap after the last one. */
  neededStart: string;
  /** From here to today comes first. */
  recentStart: string;
  /** From here to `recentStart` comes after that. Not set when there is nothing older to do. */
  oldStart?: string;
  history?: History;
}

function chooseDays(
  today: string,
  lastRuns: (string | undefined)[],
  saved: History | undefined,
  options: Pick<DailyOptions, 'days' | 'history'>,
): Days {
  const back = (days: number) => addDays(today, 1 - days);
  const max = (a: string, b: string) => (a > b ? a : b);
  const min = (a: string, b: string) => (a < b ? a : b);
  const week = back(FIRST_RUN_DAYS);
  const chosen = saved || !options.history ? undefined : back(options.history);

  // A folder that was added later starts with its last week, like a log without any history.
  const runDates = lastRuns.map((value) => value && localDate(new Date(value)));
  const isFirst = !runDates.some(Boolean);
  const fallback = isFirst && saved ? addDays(saved.to, 1) : isFirst && chosen ? max(chosen, week) : week;
  const neededStart = runDates.map((date) => date || fallback).sort()[0] ?? today;

  let history = saved ?? (chosen ? { from: chosen, to: addDays(neededStart, -1), isDone: false } : undefined);
  if (!options.days) {
    const oldStart = history && !history.isDone ? history.from : undefined;
    return { start: neededStart, neededStart, recentStart: neededStart, oldStart, history };
  }
  const start = back(options.days);
  const recentStart = max(start, min(neededStart, week));
  // Going back further than before is an answer too, so a run that is stopped is continued.
  if (history ? start < history.from : options.days >= HISTORY_DAYS) {
    history = { from: start, to: history?.to ?? addDays(recentStart, -1), isDone: false };
  }
  return { start, neededStart, recentStart, oldStart: start, history };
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

  const { kept } = await itemsBeforeDay(db, project.id, date, input.part);
  // New work that is added to a hidden entry would be hidden too, and nobody would notice.
  const recent = kept.filter(
    (item) =>
      !item.hidden &&
      // These only say what the commits show, and stay marked as such.
      !item.fromCommits &&
      !(input.isBackfill && isTouched(item)) &&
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

function failed(result: Exclude<SummaryResult<unknown>, { status: 'ok' }>): { unfinished: string; stop?: FailureCause } {
  const cause = result.status === 'unavailable' ? result.cause : undefined;
  const isFinal = cause && ['usage_limit', 'not_signed_in', 'not_installed'].includes(cause);
  return { unfinished: oneLine(result.reason), stop: isFinal ? cause : undefined };
}
