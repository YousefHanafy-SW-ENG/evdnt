import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute, join, relative } from 'node:path';
import { aiFolder, expandHome } from '../home';
import { readLines } from './jsonl';
import type {
  SessionExtract,
  SessionInfo,
  SessionList,
  SessionSource,
  SourceFolder,
  TimeWindow,
} from './types';

/** The fields evdnt uses from one transcript line. Everything is optional: the format is not ours. */
interface Row {
  type?: string;
  uuid?: string;
  timestamp?: string;
  cwd?: string;
  isMeta?: boolean;
  isSidechain?: boolean;
  isCompactSummary?: boolean;
  isApiErrorMessage?: boolean;
  origin?: { kind?: string };
  permissionDecision?: { decision?: string };
  message?: { content?: unknown };
  toolUseResult?: { bashEditDiff?: { changedFiles?: unknown } };
  /** A prompt typed while Claude was busy is stored as an attachment, not as a user message. */
  attachment?: {
    type?: string;
    prompt?: unknown;
    commandMode?: string;
    isMeta?: boolean;
    origin?: { kind?: string };
    source_uuid?: string;
  };
}

interface Block {
  type?: string;
  text?: unknown;
  id?: string;
  name?: string;
  input?: Record<string, unknown>;
  tool_use_id?: string;
  is_error?: boolean;
}

interface Entry {
  kind: 'prompt' | 'reply' | 'command' | 'file';
  at: number;
  text: string;
  toolUseId?: string;
}

interface TranscriptFile {
  path: string;
  sessionId: string;
  folder: number;
  createdAt: number;
}

interface Session {
  id: string;
  folder: number;
  cwd: string;
  entries: Entry[];
  /** Tool calls that failed, so their file was not changed. */
  failed: Set<string>;
  /** Tool calls the user or a rule refused, so their command never ran. */
  refused: Set<string>;
  start: number;
  end: number;
  rawBytes: number;
}

const MAX_COMMAND_LENGTH = 500;

export class ClaudeCodeSource implements SessionSource {
  readonly tool = 'claude_code';
  readonly #folders: SourceFolder[];
  readonly #extracts = new WeakMap<SessionInfo, SessionExtract>();

  constructor(folders: SourceFolder[]) {
    this.#folders = folders.map((f) => ({ ...f, path: expandHome(f.path) }));
  }

  async detect(): Promise<SourceFolder[]> {
    const found = await Promise.all(
      this.#folders.map((f) =>
        stat(join(f.path, 'projects')).then(
          (s) => s.isDirectory(),
          () => false,
        ),
      ),
    );
    return this.#folders.filter((_, i) => found[i]);
  }

  async listSessions(window: TimeWindow): Promise<SessionList> {
    const unreadable: string[] = [];
    const files = await this.#findFiles(window.start, unreadable);
    const sessions = new Map<string, Session>();
    const seen = new Set<string>();
    let brokenLines = 0;

    for (const file of files) {
      try {
        brokenLines += await readTranscript(file, window, sessions, seen);
      } catch {
        unreadable.push(file.path);
      }
    }

    // Claude Code records the folder without symlinks.
    const ownFolders = [aiFolder(), await realpath(aiFolder()).catch(aiFolder)];
    const result: SessionInfo[] = [];
    for (const session of sessions.values()) {
      if (!session.cwd || ownFolders.some((own) => isInside(own, session.cwd))) continue;
      const entries = usefulEntries(session);
      if (entries.length === 0) continue;
      const info: SessionInfo = {
        source: this.tool,
        externalId: session.id,
        account: this.#folders[session.folder]!.label,
        cwd: session.cwd,
        startedAt: new Date(session.start),
        endedAt: new Date(session.end),
        promptCount: entries.filter((e) => e.kind === 'prompt').length,
        rawBytes: session.rawBytes,
      };
      this.#extracts.set(info, buildExtract(entries, session.cwd));
      result.push(info);
    }
    result.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
    return { sessions: result, brokenLines, unreadable };
  }

  async extract(session: SessionInfo): Promise<SessionExtract> {
    const extract = this.#extracts.get(session);
    if (!extract) throw new Error('This session was not listed by this source.');
    return extract;
  }

  /**
   * Transcripts changed since `since`, oldest first. Only files directly in a project folder:
   * subagent transcripts are in deeper folders.
   */
  async #findFiles(since: Date, unreadable: string[]): Promise<TranscriptFile[]> {
    const files = new Map<string, TranscriptFile>();
    for (const [folder, { path }] of this.#folders.entries()) {
      const root = join(path, 'projects');
      for (const project of await list(root, unreadable)) {
        for (const name of await list(join(root, project), unreadable)) {
          if (!name.endsWith('.jsonl')) continue;
          const file = join(root, project, name);
          try {
            const real = await realpath(file);
            const info = await stat(real);
            if (files.has(real) || !info.isFile() || info.mtime < since) continue;
            files.set(real, {
              path: real,
              sessionId: basename(name, '.jsonl'),
              folder,
              createdAt: info.birthtimeMs,
            });
          } catch {
            unreadable.push(file);
          }
        }
      }
    }
    // When a resumed session repeats old messages, the oldest file keeps them.
    return [...files.values()].sort(
      (a, b) => a.createdAt - b.createdAt || a.sessionId.localeCompare(b.sessionId),
    );
  }
}

async function list(folder: string, unreadable: string[]): Promise<string[]> {
  try {
    return (await readdir(folder)).sort();
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    if (code !== 'ENOENT' && code !== 'ENOTDIR') unreadable.push(folder);
    return [];
  }
}

/** Adds the file's messages in the window to `sessions`. Returns the number of broken lines. */
async function readTranscript(
  file: TranscriptFile,
  window: TimeWindow,
  sessions: Map<string, Session>,
  seen: Set<string>,
): Promise<number> {
  let session = sessions.get(file.sessionId);
  if (!session) {
    session = {
      id: file.sessionId,
      folder: file.folder,
      cwd: '',
      entries: [],
      failed: new Set(),
      refused: new Set(),
      start: Infinity,
      end: -Infinity,
      rawBytes: 0,
    };
    sessions.set(file.sessionId, session);
  }
  // The same session copied into two folders gets the label of the folder listed first.
  session.folder = Math.min(session.folder, file.folder);

  let broken = 0;
  for await (const line of readLines(file.path)) {
    let row: Row;
    try {
      row = JSON.parse(line);
    } catch {
      broken++;
      continue;
    }
    if (typeof row !== 'object' || row === null) {
      broken++;
      continue;
    }
    if (!session.cwd && typeof row.cwd === 'string') session.cwd = row.cwd;

    const at = Date.parse(row.timestamp ?? '');
    if (!(at >= window.start.getTime() && at < window.end.getTime())) continue;
    if (row.uuid) {
      if (seen.has(row.uuid)) continue;
      seen.add(row.uuid);
    }
    session.rawBytes += Buffer.byteLength(line) + 1;
    if (row.isSidechain) continue;

    const entries = readRow(row, at, session, seen);
    session.entries.push(...entries);
    if (entries.length > 0 || row.type === 'assistant' || isToolResult(row)) {
      session.start = Math.min(session.start, at);
      session.end = Math.max(session.end, at);
    }
  }
  return broken;
}

function blocksOf(row: Row): Block[] {
  const content = row.message?.content;
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  if (!Array.isArray(content)) return [];
  return content.filter((b): b is Block => typeof b === 'object' && b !== null);
}

function textOf(blocks: Block[]): string {
  return blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim();
}

function isToolResult(row: Row): boolean {
  return row.type === 'user' && blocksOf(row).some((b) => b.type === 'tool_result');
}

function readRow(row: Row, at: number, session: Session, seen: Set<string>): Entry[] {
  if (row.type === 'assistant') return row.isApiErrorMessage ? [] : readReply(row, at);
  if (row.type === 'user') {
    if (row.isMeta || row.isCompactSummary) return [];
    return [...readToolResults(row, at, session), ...readPrompt(textOf(blocksOf(row)), row.origin, at)];
  }
  const queued = row.type === 'attachment' ? row.attachment : undefined;
  if (queued?.type === 'queued_command' && queued.commandMode === 'prompt' && !queued.isMeta) {
    if (queued.source_uuid) {
      if (seen.has(queued.source_uuid)) return [];
      seen.add(queued.source_uuid);
    }
    const content = queued.prompt;
    return readPrompt(textOf(blocksOf({ message: { content } })), queued.origin, at);
  }
  return [];
}

function readReply(row: Row, at: number): Entry[] {
  const entries: Entry[] = [];
  for (const block of blocksOf(row)) {
    if (block.type === 'text') {
      const text = textOf([block]);
      if (text) entries.push({ kind: 'reply', at, text });
    } else if (block.type === 'tool_use') {
      const { command, file_path, notebook_path } = block.input ?? {};
      if (block.name === 'Bash' && typeof command === 'string') {
        entries.push({ kind: 'command', at, text: shorten(command), toolUseId: block.id });
      }
      const path = file_path ?? notebook_path;
      if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(block.name ?? '') && typeof path === 'string') {
        entries.push({ kind: 'file', at, text: path, toolUseId: block.id });
      }
    }
  }
  return entries;
}

/** Notes failed and refused tool calls, and returns the files changed by a Bash command. */
function readToolResults(row: Row, at: number, session: Session): Entry[] {
  const decision = row.permissionDecision?.decision;
  for (const { type, tool_use_id: id, is_error } of blocksOf(row)) {
    if (type !== 'tool_result' || !id) continue;
    if (is_error) session.failed.add(id);
    if (decision && decision !== 'accept') session.refused.add(id);
  }
  const changed = row.toolUseResult?.bashEditDiff?.changedFiles;
  if (!Array.isArray(changed)) return [];
  return changed
    .filter((path) => typeof path === 'string')
    .map((text) => ({ kind: 'file', at, text }));
}

function readPrompt(raw: string, origin: Row['origin'], at: number): Entry[] {
  if (origin?.kind && origin.kind !== 'human') return [];
  const text = raw.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
  if (!text || text.startsWith('[Request interrupted by user')) return [];

  // `!command`, run by the user from the prompt.
  const shell = /^<bash-input>([\s\S]*?)<\/bash-input>/.exec(text)?.[1]?.trim();
  if (shell) return [{ kind: 'command', at, text: shorten(shell) }];

  // A slash command is only worth keeping for the words typed after it.
  if (/^<command-(name|message)>/.test(text)) {
    const name = /<command-name>([\s\S]*?)<\/command-name>/.exec(text)?.[1]?.trim() ?? '';
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1]?.trim();
    return args ? [{ kind: 'prompt', at, text: `${name} ${args}`.trim() }] : [];
  }
  if (/^<(local-command-[a-z]+|bash-(input|stdout|stderr)|task-notification)>/.test(text)) return [];
  return [{ kind: 'prompt', at, text }];
}

/** Heredocs carry file contents, so only their first line is kept. */
function shorten(command: string): string {
  const text = command
    .replace(/(<<-?\s*(['"]?)([\w-]+)\2[^\n]*)\n[\s\S]*?(?:\n[ \t]*\3[ \t]*(?=\n|$)|$)/g, '$1 …')
    .trim();
  return text.length > MAX_COMMAND_LENGTH ? `${text.slice(0, MAX_COMMAND_LENGTH)}…` : text;
}

function usefulEntries({ entries, failed, refused }: Session): Entry[] {
  return entries
    .filter(({ kind, toolUseId: id }) => {
      if (!id) return true;
      return !refused.has(id) && !(kind === 'file' && failed.has(id));
    })
    .sort((a, b) => a.at - b.at);
}

function isInside(folder: string, path: string): boolean {
  const rel = relative(folder, path);
  return rel !== '..' && !rel.startsWith('../') && !isAbsolute(rel);
}

function buildExtract(entries: Entry[], cwd: string): SessionExtract {
  const files = new Set<string>();
  const parts: string[] = [];
  for (const { kind, text } of entries) {
    if (kind === 'file') {
      files.add(isAbsolute(text) && isInside(cwd, text) ? relative(cwd, text) : text);
    } else {
      parts.push({ prompt: 'User: ', reply: 'Claude: ', command: '$ ' }[kind] + text);
    }
  }
  const filesTouched = [...files].sort();
  if (filesTouched.length > 0) {
    parts.push(['Files touched:', ...filesTouched.map((f) => `- ${f}`)].join('\n'));
  }
  return { text: parts.join('\n\n'), filesTouched };
}
