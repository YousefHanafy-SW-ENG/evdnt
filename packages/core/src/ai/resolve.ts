import { AI_PROVIDERS, readConfig, type AiProviderId } from '../config';
import { AntigravityProvider } from './antigravity';
import { ClaudeCodeProvider } from './claude-code';
import { CodexProvider } from './codex';
import type { AiProvider } from './types';

export interface ResolveAiOptions {
  /**
   * When true (used only by `evdnt doctor`), ignore malformed config.json / EVDNT_AI errors so
   * diagnostics can still run and report the config problem. Generation commands must leave this
   * false so invalid config never silently routes transcripts to a different AI provider.
   */
  ignoreConfigError?: boolean;
}

export function createAiProvider(id: AiProviderId): AiProvider {
  if (id === 'codex') return new CodexProvider();
  if (id === 'antigravity') return new AntigravityProvider();
  return new ClaudeCodeProvider();
}

/**
 * Picks the AI provider from config.json / EVDNT_AI, or auto-detects the first installed tool in
 * priority order: Claude Code, Codex CLI, Antigravity.
 */
export async function resolveAiProvider(
  preferred?: AiProviderId,
  { ignoreConfigError = false }: ResolveAiOptions = {},
): Promise<AiProvider> {
  if (preferred) return createAiProvider(preferred);

  let configured: AiProviderId | undefined;
  if (ignoreConfigError) {
    configured = await readConfig()
      .then((c) => c.ai)
      .catch(() => {
        const env = process.env.EVDNT_AI?.trim();
        return AI_PROVIDERS.includes(env as AiProviderId) ? (env as AiProviderId) : undefined;
      });
  } else {
    configured = (await readConfig()).ai;
  }
  if (configured) return createAiProvider(configured);

  const candidates = AI_PROVIDERS.map(createAiProvider);
  const statuses = await Promise.all(candidates.map((provider) => provider.check()));
  const ready = statuses.findIndex((s) => s.status === 'ready');
  if (ready !== -1) return candidates[ready]!;
  const installed = statuses.findIndex((s) => s.status !== 'not_installed');
  if (installed !== -1) return candidates[installed]!;
  return candidates[0]!;
}
