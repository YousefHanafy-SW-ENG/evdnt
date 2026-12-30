import { createSources, TOOL_ORDER } from '../capture/index';
import type { SessionTool } from '../capture/types';
import { AI_PROVIDERS, readConfig, type AiProviderId, type Config } from '../config';
import { AntigravityProvider } from './antigravity';
import { ClaudeCodeProvider } from './claude-code';
import { CodexProvider } from './codex';
import type { AiSetup } from './setup';
import type { AiProvider } from './types';

export function createAiProvider(id: AiProviderId): AiProvider {
  if (id === 'codex') return new CodexProvider();
  if (id === 'antigravity') return new AntigravityProvider();
  return new ClaudeCodeProvider();
}

/** The AI of a tool, when evdnt can write with that tool. */
export const aiOfTool = (tool: SessionTool): AiProviderId | undefined =>
  (AI_PROVIDERS as readonly string[]).includes(tool) ? (tool as AiProviderId) : undefined;

/** The tools whose session folders exist on this laptop, in the order of TOOL_ORDER. */
export async function detectedTools(config?: Config): Promise<SessionTool[]> {
  const { sources } = config ?? (await readConfig());
  const found = new Set<SessionTool>();
  for (const source of createSources(sources)) {
    if ((await source.detect()).length > 0) found.add(source.tool);
  }
  return TOOL_ORDER.filter((tool) => found.has(tool));
}

/**
 * Which AI is the main one, which writes reports, months from commits and days with commits only.
 * `chosen`: EVDNT_AI or `ai` in config.json. `only`: just one tool can write, or none, so there is
 * nothing to choose. `ask`: several tools are installed and the user has to choose once.
 */
export type MainAiChoice =
  | { kind: 'chosen'; id: AiProviderId; from: 'env' | 'config' }
  | { kind: 'only'; id: AiProviderId }
  | { kind: 'ask'; options: AiProviderId[] };

/**
 * Finds the main AI among the tools whose sessions evdnt reads. A tool whose AI is not installed
 * cannot be the main one. Without any installed AI, the first tool's AI is used, so a run says how to
 * install it and saves stats only.
 */
export async function findMainAi(
  tools: readonly SessionTool[],
  config: Pick<Config, 'ai' | 'aiFrom'>,
  providerOf: (id: AiProviderId) => AiProvider = createAiProvider,
): Promise<MainAiChoice> {
  if (config.ai) return { kind: 'chosen', id: config.ai, from: config.aiFrom ?? 'config' };
  const ids = tools.map(aiOfTool).filter((id): id is AiProviderId => id !== undefined);
  const installed: AiProviderId[] = [];
  for (const id of ids) {
    if ((await providerOf(id).check()).status !== 'not_installed') installed.push(id);
  }
  if (installed.length > 1) return { kind: 'ask', options: installed };
  return { kind: 'only', id: installed[0] ?? ids[0] ?? 'claude_code' };
}

/**
 * The AI of each tool, made once each, and the main AI among them. `mainMissing` says why there is no
 * main AI, such as when nobody could be asked which one it is.
 */
export function createAiSetup(
  main: AiProviderId | undefined,
  mainMissing?: string,
  make: (id: AiProviderId) => AiProvider = createAiProvider,
): AiSetup {
  const made = new Map<AiProviderId, AiProvider>();
  const get = (id: AiProviderId) => {
    let provider = made.get(id);
    if (!provider) {
      provider = make(id);
      made.set(id, provider);
    }
    return provider;
  };
  return {
    writer: (tool) => {
      const id = aiOfTool(tool);
      return id ? get(id) : undefined;
    },
    main: main ? get(main) : undefined,
    mainMissing: main ? undefined : mainMissing,
    all: () => [...made.values()],
  };
}

/** Why reports and months wait, when several tools are installed and nobody could choose. */
export const MAIN_AI_MISSING =
  'Several AI tools are installed and none is chosen as the main one, because there is no terminal to ask in. Run evdnt in a terminal once to choose, or set EVDNT_AI.';
