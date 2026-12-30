import { createHash } from 'node:crypto';
import { and, eq, gte, lt } from 'drizzle-orm';
import { dayWindow, TOOL_ORDER, type CapturedSession, type SessionTool } from '../capture/index';
import type { Database } from '../db/client';
import { commits, sessions } from '../db/schema';
import type { Commit } from '../git/index';
import { getMeta, listMeta, metaKeys, readDayKey, type Reader } from './meta';
import type { Project } from './projects';
import { parseParts } from './session-parts';

/** A session with its project on one day. The text is redacted. */
export interface SessionOfDay {
  project: Project;
  session: CapturedSession;
  text: string;
}

/**
 * Which AI writes a part of a project day: the sessions of one tool go only to that tool's own AI,
 * and a day with commits only goes to the main AI.
 */
export type DayPart = SessionTool | 'commits';

/** Everything known about one part of one project's work on one day. */
export interface DayInput {
  project: Pick<Project, 'id' | 'name'>;
  date: string;
  part: DayPart;
  /** Read from this laptop now, to be saved. Commit messages are redacted. */
  captured: SessionOfDay[];
  newCommits: Commit[];
  /** `captured` and `newCommits`, plus what is only in the database, from
   * transcripts that are gone. */
  sessions: { key: string; startedAt: Date; text: string }[];
  commits: { committedAt: Date; message: string }[];
  /** A session of this day went to another project. */
  hasLost: boolean;
  hash: string;
  /** The hash this day was last finished with. */
  savedHash: string | undefined;
  /** It was saved without its text. */
  isUnfinished: boolean;
  /** A day from before evdnt was used, written for the first time. Entries that the user touched
   * stay exactly as they are. */
  isBackfill?: boolean;
}

export const sessionKey = (s: { source: string; externalId: string }) => `${s.source}:${s.externalId}`;

/** A rebase makes a new sha but keeps the author time and the first line. */
export const commitKey = (c: { committedAt: Date; message: string }) =>
  `${c.committedAt.getTime()} ${c.message.split('\n')[0]!.trim()}`;

/**
 * The project days of one date that are new, changed or unfinished. `visible` holds every project
 * that is not hidden. A project that lost a session to another one comes first: if the run stops in
 * between, the next one still sees the move.
 */
export async function findChangedDays(
  db: Database,
  date: string,
  captured: SessionOfDay[],
  commitsByProject: Map<string, Commit[]>,
  visible: Map<string, Project>,
): Promise<DayInput[]> {
  const { start, end } = dayWindow(date);
  type Group = Omit<DayInput, 'hasLost' | 'hash' | 'savedHash' | 'isUnfinished'>;
  const groups = new Map<string, Group>();
  const keyOf = (projectId: string, part: DayPart) => `${projectId}:${part}`;
  const group = (projectId: string, part: DayPart) => {
    const project = visible.get(projectId);
    if (!project) return undefined;
    let found = groups.get(keyOf(projectId, part));
    if (!found) {
      found = { project, date, part, captured: [], newCommits: [], sessions: [], commits: [] };
      groups.set(keyOf(projectId, part), found);
    }
    return found;
  };
  const partsOf = (projectId: string) => [...groups.values()].filter((g) => g.project.id === projectId);

  const losing = new Set<string>();
  const now = new Map(captured.map((c) => [sessionKey(c.session), c]));
  // A day of margin, because the laptop can have changed its time zone.
  const margin = 24 * 3600_000;
  const saved = await db
    .select()
    .from(sessions)
    .where(
      and(
        lt(sessions.startedAt, new Date(end.getTime() + margin)),
        gte(sessions.endedAt, new Date(start.getTime() - margin)),
      ),
    );
  for (const row of saved) {
    const part = parseParts(row.extractText)[date];
    if (!part) continue;
    const key = sessionKey(row);
    const current = now.get(key);
    if (!current) {
      const startedAt = new Date(part.startedAt);
      group(part.projectId, row.source)?.sessions.push({ key, startedAt, text: part.text });
    } else if (current.project.id !== part.projectId) {
      group(part.projectId, row.source);
      losing.add(keyOf(part.projectId, row.source));
    }
  }
  for (const item of captured) {
    const found = group(item.project.id, item.session.source);
    found?.captured.push(item);
    found?.sessions.push({
      key: sessionKey(item.session),
      startedAt: item.session.startedAt,
      text: item.text,
    });
  }
  // Commits belong to no tool. They go with the first tool of the day in the order of TOOL_ORDER,
  // so a day of one tool is written as before, or to the main AI on a day without sessions.
  const commitPart = (projectId: string): DayPart => {
    const tools = partsOf(projectId).map((g) => g.part);
    return TOOL_ORDER.find((tool) => tools.includes(tool)) ?? 'commits';
  };
  for (const [projectId, list] of commitsByProject) {
    if (list.some((c) => c.committedAt >= start && c.committedAt < end)) group(projectId, commitPart(projectId));
  }
  for (const key of (await listMeta(db, metaKeys.unfinished(date, ''))).keys()) {
    const { projectId, part } = readDayKey(key);
    if (part) group(projectId, part as DayPart);
    // A mark from before parts: the day is written again, in parts.
    else if (partsOf(projectId).length === 0) group(projectId, 'commits');
  }

  const changed: DayInput[] = [];
  for (const [key, input] of groups) {
    const projectId = input.project.id;
    const ownsCommits = input.part === commitPart(projectId);
    const savedCommits = await db
      .select()
      .from(commits)
      .where(
        and(
          eq(commits.projectId, projectId),
          gte(commits.committedAt, start),
          lt(commits.committedAt, end),
        ),
      );
    const seen = new Set<string>();
    const addCommit = (commit: { committedAt: Date; message: string }) => {
      const key = commitKey(commit);
      if (seen.has(key)) return false;
      seen.add(key);
      input.commits.push(commit);
      return true;
    };
    if (ownsCommits) {
      savedCommits.forEach(addCommit);
      for (const commit of commitsByProject.get(projectId) ?? []) {
        if (commit.committedAt < start || commit.committedAt >= end) continue;
        if (addCommit(commit)) input.newCommits.push(commit);
      }
    }

    const hash = hashOf(input);
    const savedHash = await savedHashOf(db, date, projectId, input.part);
    const isUnfinished =
      (await getMeta(db, metaKeys.unfinished(date, projectId, input.part))) !== undefined ||
      (await getMeta(db, metaKeys.unfinished(date, projectId))) !== undefined;
    if (hash !== savedHash || isUnfinished) {
      changed.push({ ...input, hasLost: losing.has(key), hash, savedHash, isUnfinished });
    }
  }
  const order = (input: DayInput) => (input.hasLost ? 0 : 1);
  return changed.sort((a, b) => order(a) - order(b));
}

/** The hash a part was last finished with. A log from before parts has one for the whole day. */
export async function savedHashOf(db: Reader, date: string, projectId: string, part: DayPart) {
  return (await getMeta(db, metaKeys.saved(date, projectId, part))) ?? (await getMeta(db, metaKeys.saved(date, projectId)));
}

function hashOf({ sessions, commits }: Pick<DayInput, 'sessions' | 'commits'>): string {
  const work = [sessions.map((s) => [s.key, s.text]).sort(), commits.map(commitKey).sort()];
  return createHash('sha256').update(JSON.stringify(work)).digest('hex');
}
