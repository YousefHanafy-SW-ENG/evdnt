import { createHash } from 'node:crypto';
import { and, eq, gte, lt } from 'drizzle-orm';
import { dayWindow, type CapturedSession } from '../capture/index';
import type { Database } from '../db/client';
import { commits, sessions } from '../db/schema';
import type { Commit } from '../git/index';
import { getMeta, listMeta, metaKeys } from './meta';
import type { Project } from './projects';
import { parseParts } from './session-parts';

/** A session with its project on one day. The text is redacted. */
export interface SessionOfDay {
  project: Project;
  session: CapturedSession;
  text: string;
}

/** Everything known about one project's work on one day. */
export interface DayInput {
  project: Pick<Project, 'id' | 'name'>;
  date: string;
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
  const groups = new Map<string, Omit<DayInput, 'hasLost' | 'hash' | 'savedHash' | 'isUnfinished'>>();
  const group = (projectId: string) => {
    const project = visible.get(projectId);
    if (!project) return undefined;
    let found = groups.get(projectId);
    if (!found) {
      found = { project, date, captured: [], newCommits: [], sessions: [], commits: [] };
      groups.set(projectId, found);
    }
    return found;
  };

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
      group(part.projectId)?.sessions.push({ key, startedAt, text: part.text });
    } else if (current.project.id !== part.projectId) {
      group(part.projectId);
      losing.add(part.projectId);
    }
  }
  for (const item of captured) {
    const found = group(item.project.id);
    found?.captured.push(item);
    found?.sessions.push({
      key: sessionKey(item.session),
      startedAt: item.session.startedAt,
      text: item.text,
    });
  }
  for (const [projectId, list] of commitsByProject) {
    if (list.some((c) => c.committedAt >= start && c.committedAt < end)) group(projectId);
  }
  for (const key of (await listMeta(db, metaKeys.unfinished(date, ''))).keys()) {
    group(key.slice(metaKeys.unfinished(date, '').length));
  }

  const changed: DayInput[] = [];
  for (const [projectId, input] of groups) {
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
    savedCommits.forEach(addCommit);
    for (const commit of commitsByProject.get(projectId) ?? []) {
      if (commit.committedAt < start || commit.committedAt >= end) continue;
      if (addCommit(commit)) input.newCommits.push(commit);
    }

    const hash = hashOf(input);
    const savedHash = await getMeta(db, metaKeys.saved(date, projectId));
    const isUnfinished = (await getMeta(db, metaKeys.unfinished(date, projectId))) !== undefined;
    if (hash !== savedHash || isUnfinished) {
      changed.push({ ...input, hasLost: losing.has(projectId), hash, savedHash, isUnfinished });
    }
  }
  const order = (input: DayInput) => (input.hasLost ? 0 : 1);
  return changed.sort((a, b) => order(a) - order(b));
}

function hashOf({ sessions, commits }: Pick<DayInput, 'sessions' | 'commits'>): string {
  const work = [sessions.map((s) => [s.key, s.text]).sort(), commits.map(commitKey).sort()];
  return createHash('sha256').update(JSON.stringify(work)).digest('hex');
}
