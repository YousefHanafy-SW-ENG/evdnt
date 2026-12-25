import type { z } from 'zod';

/** Instructions for the AI, and the shape its JSON reply must have. */
export interface Prompt<T> {
  instructions: string;
  schema: z.ZodType<T>;
}

export type FailureCause = 'usage_limit' | 'not_signed_in' | 'timeout' | 'not_installed' | 'other';

export type SummaryResult<T> =
  | { status: 'ok'; data: T }
  /** The AI answered twice, but not with valid JSON. Save the stats and try again on the next run. */
  | { status: 'bad_reply'; reason: string }
  /** The AI could not answer now. Save the stats and try this day again on the next run. */
  | { status: 'unavailable'; cause: FailureCause; reason: string };

/** Whether an AI tool can be used, and what to do if not. */
export interface AiStatus {
  /** `unknown` when it is installed but does not say whether it is signed in. */
  status: 'ready' | 'not_installed' | 'not_signed_in' | 'unknown';
  /** What the user has to do, as a full sentence. */
  fix?: string;
}

/** One AI tool that can write summaries. */
export interface AiProvider {
  readonly name: string;
  /** How often the AI was asked so far, retries included. */
  readonly calls: number;
  /** Looks at the tool itself, without asking the AI anything, so it costs nothing. */
  check(): Promise<AiStatus>;
  /** `input` is data, already redacted. Never throws for a failure of the AI itself. */
  summarize<T>(prompt: Prompt<T>, input: string): Promise<SummaryResult<T>>;
  /** Ends the calls that are still busy, for when evdnt itself stops. */
  stop?(): void;
}

/** The AI could not answer at all. The message is shown to the user. */
export class AiError extends Error {
  readonly failure: FailureCause;

  constructor(failure: FailureCause, message: string) {
    super(message);
    this.name = 'AiError';
    this.failure = failure;
  }
}
