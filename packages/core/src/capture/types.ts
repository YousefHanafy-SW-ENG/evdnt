/** From `start` up to, but not including, `end`. */
export interface TimeWindow {
  start: Date;
  end: Date;
}

/** Supported and planned AI tools whose sessions evdnt knows about. */
export type SessionTool = 'claude_code' | 'codex' | 'antigravity' | 'gemini_cli' | 'cursor';

/** A session folder and its account label, as listed in config.json. */
export interface SourceFolder {
  label: string;
  path: string;
}

/** A session folder paired with the AI tool that owns it. */
export interface ConfiguredFolder extends SourceFolder {
  tool: SessionTool;
}

/** One session, limited to the messages inside the requested window. */
export interface SessionInfo {
  source: SessionTool;
  externalId: string;
  /** Label of the folder it was found in. */
  account: string;
  /** The folder the session was started in, even if it moved around later. */
  cwd: string;
  /** First and last message inside the window. */
  startedAt: Date;
  endedAt: Date;
  promptCount: number;
  /** Size of the session's raw records inside the window. */
  rawBytes: number;
}

export interface SessionExtract {
  /** Prompts, replies and commands in order, then the files touched. Not redacted yet. */
  text: string;
  /** Files written or edited, relative to `cwd` when inside it. */
  filesTouched: string[];
}

export interface SessionList {
  sessions: SessionInfo[];
  /** Lines that were not valid records and were skipped. */
  brokenLines: number;
  /** Files or folders that exist but could not be read. */
  unreadable: string[];
}

/** Like `SessionList`, with the sessions of each local day by `YYYY-MM-DD`. */
export interface SessionDays extends Omit<SessionList, 'sessions'> {
  days: Map<string, SessionInfo[]>;
}

/** One AI tool that evdnt can read sessions from. */
export interface SessionSource {
  readonly tool: SessionInfo['source'];
  /** The configured folders that exist on this machine and hold sessions. */
  detect(): Promise<SourceFolder[]>;
  /** Every session with activity in the window, each session id once. */
  listSessions(window: TimeWindow): Promise<SessionList>;
  /**
   * The same as `listSessions` for every day in the window, but reads each file only once. A
   * session that went on for two days is in both, each time with only the messages of that day.
   */
  listDays(window: TimeWindow): Promise<SessionDays>;
  /** The useful text of a session returned by `listSessions` or `listDays`. */
  extract(session: SessionInfo): Promise<SessionExtract>;
}
