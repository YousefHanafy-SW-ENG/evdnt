/** What one session holds for one day. A session can go on for days and change project. */
export interface SessionPart {
  projectId: string;
  /** UTC milliseconds. */
  startedAt: number;
  endedAt: number;
  promptCount: number;
  /** Already redacted. */
  text: string;
}

/** The value of `sessions.extract_text`: one part per local day, by `YYYY-MM-DD`. */
export type SessionParts = Record<string, SessionPart>;

export function parseParts(extractText: string | undefined): SessionParts {
  try {
    const value: unknown = JSON.parse(extractText ?? '{}');
    return typeof value === 'object' && value !== null ? (value as SessionParts) : {};
  } catch {
    return {};
  }
}
