import type { SessionExtract, SessionInfo, SessionSource, TimeWindow } from './types';

export { ClaudeCodeSource } from './claude-code';
export * from './types';
export { addDays, datesBetween, dayWindow, localDate } from './window';

export interface CapturedSession extends SessionInfo {
  extract: SessionExtract;
}

export interface Capture {
  /** Sessions grouped by the folder they ran in, oldest first. */
  projects: { cwd: string; sessions: CapturedSession[] }[];
  brokenLines: number;
  unreadable: string[];
}

export interface CaptureDays extends Omit<Capture, 'projects'> {
  /** The sessions of each local day, by `YYYY-MM-DD`. Only days that have any. */
  days: Map<string, CapturedSession[]>;
}

/** Everything the sources recorded in the window, split by day. */
export async function captureDays(sources: SessionSource[], window: TimeWindow): Promise<CaptureDays> {
  const capture: CaptureDays = { days: new Map(), brokenLines: 0, unreadable: [] };
  for (const source of sources) {
    const { days, brokenLines, unreadable } = await source
      .listDays(window)
      // One tool that cannot be read must not stop the others.
      .catch(() => ({ days: new Map<string, SessionInfo[]>(), brokenLines: 0, unreadable: [`all ${source.tool} sessions`] }));
    capture.brokenLines += brokenLines;
    capture.unreadable.push(...unreadable);
    for (const [date, sessions] of days) {
      const list = capture.days.get(date) ?? [];
      for (const session of sessions) list.push({ ...session, extract: await source.extract(session) });
      capture.days.set(date, list);
    }
  }
  return capture;
}

/** Everything the sources recorded in the window. */
export async function captureSessions(
  sources: SessionSource[],
  window: TimeWindow,
): Promise<Capture> {
  const byCwd = new Map<string, CapturedSession[]>();
  const capture: Capture = { projects: [], brokenLines: 0, unreadable: [] };
  for (const source of sources) {
    const { sessions, brokenLines, unreadable } = await source
      .listSessions(window)
      // One tool that cannot be read must not stop the others.
      .catch(() => ({ sessions: [], brokenLines: 0, unreadable: [`all ${source.tool} sessions`] }));
    capture.brokenLines += brokenLines;
    capture.unreadable.push(...unreadable);
    for (const session of sessions) {
      const group = byCwd.get(session.cwd) ?? [];
      group.push({ ...session, extract: await source.extract(session) });
      byCwd.set(session.cwd, group);
    }
  }
  capture.projects = [...byCwd].map(([cwd, sessions]) => ({ cwd, sessions }));
  return capture;
}
