import { AntigravitySource } from './antigravity';
import { ClaudeCodeSource } from './claude-code';
import { CodexSource } from './codex';
import type {
  ConfiguredFolder,
  SessionExtract,
  SessionInfo,
  SessionSource,
  SessionTool,
  SourceFolder,
  TimeWindow,
} from './types';

export { AntigravitySource } from './antigravity';
export { ClaudeCodeSource } from './claude-code';
export { CodexSource } from './codex';
export * from './types';
export { addDays, datesBetween, dayWindow, localDate } from './window';

export const TOOL_NAMES: Record<SessionTool, string> = {
  claude_code: 'Claude Code',
  codex: 'Codex CLI',
  antigravity: 'Antigravity',
  gemini_cli: 'Gemini CLI',
  cursor: 'Cursor',
};

/** The tools evdnt reads, in the order of the provider table in docs/plan.md. */
export const TOOL_ORDER = ['claude_code', 'codex', 'antigravity'] as const satisfies readonly SessionTool[];
export const SUPPORTED_CAPTURE_TOOLS = new Set<SessionTool>(TOOL_ORDER);
export const EXPERIMENTAL_TOOLS = new Set<SessionTool>(['codex', 'antigravity', 'gemini_cli', 'cursor']);
export const ISSUES_URL = 'https://github.com/YousefHanafy-SW-ENG/evdnt/issues';

/** One-line notice for experimental tools, or undefined when none are present. */
export function experimentalNotice(tools: Iterable<SessionTool>): string | undefined {
  const names = [...new Set(tools)].filter((t) => EXPERIMENTAL_TOOLS.has(t)).map((t) => TOOL_NAMES[t]);
  if (names.length === 0) return undefined;
  const verb = names.length === 1 ? 'is' : 'are';
  return `${names.join(' and ')} support ${verb} experimental. Report problems at ${ISSUES_URL}`;
}

export function createSource(tool: SessionTool, folders: SourceFolder[]): SessionSource | undefined {
  if (tool === 'claude_code') return new ClaudeCodeSource(folders);
  if (tool === 'codex') return new CodexSource(folders);
  if (tool === 'antigravity') return new AntigravitySource(folders);
  return undefined;
}

/** Instantiates one SessionSource per supported tool that appears in `configured`. */
export function createSources(configured: readonly ConfiguredFolder[]): SessionSource[] {
  const byTool = new Map<SessionTool, SourceFolder[]>();
  for (const { tool, label, path } of configured) {
    if (!SUPPORTED_CAPTURE_TOOLS.has(tool)) continue;
    byTool.set(tool, [...(byTool.get(tool) ?? []), { label, path }]);
  }
  const sources: SessionSource[] = [];
  for (const [tool, folders] of byTool) {
    const source = createSource(tool, folders);
    if (source) sources.push(source);
  }
  return sources;
}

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
