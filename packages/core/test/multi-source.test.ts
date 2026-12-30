import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createClient } from '@libsql/client/sqlite3';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { openDatabase, runDaily, sessions } from '../src/index';
import { createHome, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-03-10T18:00:00'));
  home = createHome();
  ai = mockAi();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

test('runDaily captures Claude Code, Codex CLI and Antigravity sessions, each written by its own AI', async () => {
  const repoDir = join(home.home, 'shop');
  mkdirSync(repoDir, { recursive: true });

  // 1. Claude Code session
  home.prompt('claude-1', 'shop', '2026-03-10 09:00', 'Add checkout validation');

  // 2. Codex CLI session in the same repo
  const codexAt = new Date('2026-03-10T11:00:00').toISOString();
  home.write(
    '.codex/sessions/2026/03/10/rollout-1.jsonl',
    [
      JSON.stringify({
        timestamp: codexAt,
        type: 'session_meta',
        payload: { id: 'codex-1', cwd: repoDir, history_mode: 'paginated' },
      }),
      JSON.stringify({
        timestamp: codexAt,
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: { type: 'UserMessage', id: 'u1', content: [{ type: 'text', text: 'Write checkout unit tests' }] },
        },
      }),
      JSON.stringify({
        timestamp: codexAt,
        type: 'event_msg',
        payload: {
          type: 'item_completed',
          item: { type: 'AgentMessage', id: 'a1', content: [{ type: 'Text', text: 'Added 4 unit tests.' }] },
        },
      }),
    ].join('\n') + '\n',
  );

  // 3. Antigravity CLI session in the same repo
  const agyAt = new Date('2026-03-10T14:00:00').toISOString();
  home.write(
    '.gemini/antigravity-cli/brain/agy-1/.system_generated/logs/transcript.jsonl',
    [
      JSON.stringify({
        step_index: 0,
        source: 'USER_EXPLICIT',
        type: 'USER_INPUT',
        status: 'DONE',
        created_at: agyAt,
        content: '<USER_REQUEST>\nRefactor tax calculation helper\n</USER_REQUEST>',
      }),
      JSON.stringify({
        step_index: 1,
        source: 'MODEL',
        type: 'PLANNER_RESPONSE',
        status: 'DONE',
        created_at: agyAt,
        content: 'Refactored tax calculation into src/tax.ts.',
        tool_calls: [{ name: 'edit_file', args: { Path: join(repoDir, 'src/tax.ts') } }],
      }),
    ].join('\n') + '\n',
  );
  const dbPath = join(home.home, '.gemini/antigravity-cli/conversation_summaries.db');
  mkdirSync(dirname(dbPath), { recursive: true });
  const agyDb = createClient({ url: pathToFileURL(dbPath).href });
  try {
    await agyDb.execute(
      `CREATE TABLE conversation_summaries (conversation_id TEXT PRIMARY KEY, workspace_uris TEXT NOT NULL, parent_conversation_id TEXT NOT NULL DEFAULT '', nesting_depth INTEGER NOT NULL DEFAULT 0)`,
    );
    await agyDb.execute({
      sql: 'INSERT INTO conversation_summaries (conversation_id, workspace_uris) VALUES (?, ?)',
      args: ['agy-1', JSON.stringify([pathToFileURL(repoDir).href])],
    });
  } finally {
    agyDb.close();
  }

  const codex = mockAi();
  const agy = mockAi();
  const writers = { claude_code: ai, codex, antigravity: agy } as const;
  const setup = {
    writer: (tool: string) => writers[tool as keyof typeof writers],
    main: ai,
    all: () => [ai, codex, agy],
  };
  const result = await runDaily({ setup });
  expect(result.finished).toBe(3);
  expect(ai.dayInputs).toHaveLength(1);
  expect(ai.dayInputs[0]).toContain('Add checkout validation');
  expect(ai.dayInputs[0]).not.toContain('Write checkout unit tests');
  expect(codex.dayInputs).toHaveLength(1);
  expect(codex.dayInputs[0]).toContain('Write checkout unit tests');
  expect(codex.dayInputs[0]).not.toContain('Add checkout validation');
  expect(agy.dayInputs).toHaveLength(1);
  expect(agy.dayInputs[0]).toContain('Refactor tax calculation helper');
  expect(agy.dayInputs[0]).not.toContain('Write checkout unit tests');

  const db = await openDatabase();
  try {
    const saved = await db.select().from(sessions);
    expect(saved.map((s) => [s.source, s.externalId]).sort()).toEqual([
      ['antigravity', 'agy-1'],
      ['claude_code', 'claude-1'],
      ['codex', 'codex-1'],
    ]);
  } finally {
    db.$client.close();
  }

  // Re-running makes no AI call and creates no duplicates.
  const callsBefore = ai.calls + codex.calls + agy.calls;
  await runDaily({ setup });
  expect(ai.calls + codex.calls + agy.calls).toBe(callsBefore);
});
