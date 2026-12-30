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
 * Picks the AI provider from config.json / EVDNT_AI, or else the first installed tool in the order
 * of the provider table in docs/plan.md: Claude Code, Codex CLI, Antigravity. Installed is enough:
 * a tool that is installed but not signed in is still chosen, so the transcripts never move to
 * another company's AI just because a check was slow or unclear.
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

  // One at a time, so a later tool is only started when the ones before it are missing.
  for (const id of AI_PROVIDERS) {
    const provider = createAiProvider(id);
    if ((await provider.check()).status !== 'not_installed') return provider;
  }
  return createAiProvider(AI_PROVIDERS[0]);
}
