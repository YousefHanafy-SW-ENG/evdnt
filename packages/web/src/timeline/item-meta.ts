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

/** `Feature with TypeScript, Node.js. Written by Claude Code on 22 December.` */
export function writtenLine({ type, tech, tool, fromCommits, firstDate, lastDate }: WorkItem): string {
  const what = tech.length > 0 ? `${type} with ${tech.join(', ')}.` : `${type}.`;
  const by = tool ? `Written by ${TOOL_LABELS[tool]}` : fromCommits ? 'Written from commits' : 'Written';
  const when = firstDate === lastDate ? `on ${dayName(lastDate)}` : `from ${dayName(firstDate)} to ${dayName(lastDate)}`;
  return `${what} ${by} ${when}.`;
}

const dayName = (day: string) =>
  new Date(`${day}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' });
