import type { ItemTool, WorkItem } from '@evdnt/server/types';

/** The names of the tools, as the entries show them. */
export const TOOL_LABELS: Record<ItemTool, string> = {
  claude_code: 'Claude Code',
  codex: 'Codex CLI',
  antigravity: 'Antigravity',
  gemini_cli: 'Gemini CLI',
  cursor: 'Cursor',
};

/** `bookshop, bug fix, Claude Code` or `bookshop, bug fix, from commits` */
export const itemMeta = ({ project, type, fromCommits, tool }: WorkItem) =>
  [
    project.name,
    type.toLowerCase(),
    ...(tool ? [TOOL_LABELS[tool]] : []),
    ...(fromCommits ? ['from commits'] : []),
  ].join(', ');
