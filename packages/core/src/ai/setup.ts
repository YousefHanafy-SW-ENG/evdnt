import type { SessionTool } from '../capture/types';
import type { AiProvider } from './types';

/**
 * Which AI writes what. The sessions of each tool are written only by that tool's own AI, never by
 * another one. Reports, months and days with commits only are written by the main AI.
 */
export interface AiSetup {
  /** The AI of one tool, or undefined when evdnt cannot write with that tool. */
  writer(tool: SessionTool): AiProvider | undefined;
  /** Writes reports, months from commits and days with commits only. */
  main?: AiProvider;
  /** Why there is no main AI, as a full sentence. */
  mainMissing?: string;
  /** Every AI in this setup, once each. */
  all(): AiProvider[];
}

/** One AI for everything, as in tests and for a single tool. */
export function singleAi(provider: AiProvider): AiSetup {
  return { writer: () => provider, main: provider, all: () => [provider] };
}
