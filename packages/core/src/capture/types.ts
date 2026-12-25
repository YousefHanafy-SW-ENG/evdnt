/** From `start` up to, but not including, `end`. */
export interface TimeWindow {
  start: Date;
  end: Date;
}

/** A session folder and its account label, as listed in ~/.evdnt/config.json. */
export interface SourceFolder {
  label: string;
  path: string;
}

/** One session, limited to the messages inside the requested window. */
export interface SessionInfo {
  source: 'claude_code' | 'codex' | 'gemini_cli' | 'cursor';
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

/** One AI tool that evdnt can read sessions from. */
export interface SessionSource {
  readonly tool: SessionInfo['source'];
  /** The configured folders that exist on this machine and hold sessions. */
  detect(): Promise<SourceFolder[]>;
  /** Every session with activity in the window, each session id once. */
  listSessions(window: TimeWindow): Promise<SessionList>;
  /** The useful text of a session returned by this source's `listSessions`. */
  extract(session: SessionInfo): Promise<SessionExtract>;
}
