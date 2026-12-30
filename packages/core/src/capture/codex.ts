import { readdir, realpath, stat } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { aiFolder, expandHome } from '../home';
import { buildExtract, isEvdntRequest, isInside, shortenCommand, type ExtractEntry } from './helpers';
import { readLines, readZstdLines, supportsZstd } from './jsonl';
import { localDate } from './window';
import type {
  SessionDays,
  SessionExtract,
  SessionInfo,
  SessionList,
  SessionSource,
  SourceFolder,
  TimeWindow,
} from './types';

interface CodexRow {
  timestamp?: string;
  type?: string;
  payload?: Record<string, unknown>;
}

interface CodexFile {
  path: string;
  fallbackId: string;
  folder: number;
  createdAt: number;
  compressed: boolean;
}

interface Place {
  folder: number;
  cwd: string;
}

interface Session {
  id: string;
  place: Place;
  entries: ExtractEntry[];
  start: number;
  end: number;
  rawBytes: number;
}

interface SessionGroups {
  groupOf: (at: number) => string;
  places: Map<string, Place>;
  groups: Map<string, Map<string, Session>>;
}

const SHELL_TOOLS = new Set(['shell', 'shell_command', 'exec_command', 'exec', 'local_shell_call']);
const MAX_WALK_DEPTH = 4;
/** Window for deduplicating transitional rollouts that emit both legacy and item_completed events. */
const DEDUP_WINDOW_MS = 5000;

type MessageEvent = 'legacy' | 'item';

interface SeenState {
  ids: Set<string>;
  /**
   * The last unmatched message per `${sessionId}:${kind}:${text}`, and which kind of event gave it,
   * so the legacy and item_completed copies of one message in a transitional rollout count once.
   */
  recentText: Map<string, { at: number; via: MessageEvent }>;
}

/** Reads Codex CLI rollout transcripts from `<folder>/sessions/` (`.jsonl` and `.jsonl.zst`). */
export class CodexSource implements SessionSource {
  readonly tool = 'codex';
  readonly #folders: SourceFolder[];
  readonly #extracts = new WeakMap<SessionInfo, SessionExtract>();

  constructor(folders: SourceFolder[]) {
    this.#folders = folders.map((f) => ({ ...f, path: expandHome(f.path) }));
  }

  async detect(): Promise<SourceFolder[]> {
    const found = await Promise.all(
      this.#folders.map((f) =>
        stat(join(f.path, 'sessions')).then(
          (s) => s.isDirectory(),
          () => false,
        ),
      ),
    );
    return this.#folders.filter((_, i) => found[i]);
  }

  async listSessions(window: TimeWindow): Promise<SessionList> {
    const { groups, ...rest } = await this.#read(window, () => '');
    return { sessions: groups.get('') ?? [], ...rest };
  }

  async listDays(window: TimeWindow): Promise<SessionDays> {
    const { groups, ...rest } = await this.#read(window, (at) => localDate(new Date(at)));
    return { days: groups, ...rest };
  }

  async extract(session: SessionInfo): Promise<SessionExtract> {
    const extract = this.#extracts.get(session);
    if (!extract) throw new Error('This session was not listed by this source.');
    return extract;
  }

  async #read(window: TimeWindow, groupOf: (at: number) => string) {
    const unreadable: string[] = [];
    const files = await this.#findFiles(window.start, unreadable);
    const sessions: SessionGroups = { groupOf, places: new Map(), groups: new Map() };
    const seen: SeenState = { ids: new Set(), recentText: new Map() };
    let brokenLines = 0;

    for (const file of files) {
      try {
        brokenLines += await readCodexTranscript(file, window, sessions, seen);
      } catch {
        unreadable.push(file.path);
      }
    }

    const ownFolders = [aiFolder(), await realpath(aiFolder()).catch(aiFolder)];
    const groups = new Map<string, SessionInfo[]>();
    for (const [group, list] of sessions.groups) {
      const result: SessionInfo[] = [];
      for (const session of list.values()) {
        const { cwd, folder } = session.place;
        if (!cwd || ownFolders.some((own) => isInside(own, cwd))) continue;
        if (session.entries.length === 0) continue;
        // evdnt's own calls are run with --ephemeral and save nothing, but a version that saves
        // them anyway must not turn them into work.
        if (session.entries.some((e) => e.kind === 'prompt' && isEvdntRequest(e.text))) continue;
        const entries = [...session.entries].sort((a, b) => a.at - b.at);
        const info: SessionInfo = {
          source: this.tool,
          externalId: session.id,
          account: this.#folders[folder]!.label,
          cwd,
          startedAt: new Date(session.start),
          endedAt: new Date(session.end),
          promptCount: entries.filter((e) => e.kind === 'prompt').length,
          rawBytes: session.rawBytes,
        };
        this.#extracts.set(info, buildExtract(entries, cwd, 'Codex: '));
        result.push(info);
      }
      result.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
      if (result.length > 0) groups.set(group, result);
    }
    return { groups, brokenLines, unreadable };
  }

  async #findFiles(since: Date, unreadable: string[]): Promise<CodexFile[]> {
    const files = new Map<string, CodexFile>();
    const canDecompress = supportsZstd();

    const walk = async (dir: string, folder: number, depth: number): Promise<void> => {
      let entries;
      try {
        entries = await readdir(dir, { withFileTypes: true });
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code !== 'ENOENT' && code !== 'ENOTDIR') unreadable.push(dir);
        return;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < MAX_WALK_DEPTH) await walk(full, folder, depth + 1);
          continue;
        }
        const compressed = entry.name.endsWith('.jsonl.zst');
        if (!compressed && !entry.name.endsWith('.jsonl')) continue;
        try {
          const real = await realpath(full);
          const info = await stat(real);
          if (files.has(real) || !info.isFile() || info.mtime < since) continue;
          if (compressed && !canDecompress) {
            unreadable.push(real);
            continue;
          }
          const stem = compressed ? basename(entry.name, '.jsonl.zst') : basename(entry.name, '.jsonl');
          files.set(real, {
            path: real,
            fallbackId: stem,
            folder,
            createdAt: info.birthtimeMs,
            compressed,
          });
        } catch {
          unreadable.push(full);
        }
      }
    };

    for (const [folder, { path }] of this.#folders.entries()) {
      await walk(join(path, 'sessions'), folder, 0);
    }
    return [...files.values()].sort(
      (a, b) => a.createdAt - b.createdAt || a.fallbackId.localeCompare(b.fallbackId),
    );
  }
}

function sessionOf({ groups }: SessionGroups, group: string, id: string, place: Place): Session {
  const list = groups.get(group) ?? new Map<string, Session>();
  groups.set(group, list);
  let session = list.get(id);
  if (!session) {
    session = {
      id,
      place,
      entries: [],
      start: Infinity,
      end: -Infinity,
      rawBytes: 0,
    };
    list.set(id, session);
  }
  return session;
}

async function readCodexTranscript(
  file: CodexFile,
  window: TimeWindow,
  sessions: SessionGroups,
  seen: SeenState,
): Promise<number> {
  let sessionId = file.fallbackId;
  let cwd = '';
  let isPaginated = false;
  let isSubagent = false;
  let broken = 0;

  const lines = file.compressed ? readZstdLines(file.path) : readLines(file.path);
  let lineIndex = 0;

  for await (const line of lines) {
    lineIndex++;
    let row: CodexRow;
    try {
      row = JSON.parse(line);
    } catch {
      broken++;
      continue;
    }
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      broken++;
      continue;
    }
    const payload = isObject(row.payload) ? row.payload : undefined;

    if (row.type === 'session_meta' && payload) {
      const id = stringOf(payload.id) || stringOf(payload.session_id);
      if (id) sessionId = id;
      if (!cwd && typeof payload.cwd === 'string') cwd = payload.cwd;
      if (payload.history_mode === 'paginated') isPaginated = true;
      if (isCodexSubagent(payload)) {
        isSubagent = true;
        break;
      }
      continue;
    }

    if (isSubagent) break;

    const place = sessions.places.get(sessionId) ?? { folder: file.folder, cwd };
    if (!place.cwd && cwd) place.cwd = cwd;
    place.folder = Math.min(place.folder, file.folder);
    sessions.places.set(sessionId, place);

    const at = Date.parse(row.timestamp ?? '');
    if (!(at >= window.start.getTime() && at < window.end.getTime())) continue;

    const session = sessionOf(sessions, sessions.groupOf(at), sessionId, place);
    session.rawBytes += Buffer.byteLength(line) + 1;

    const entries = isPaginated
      ? readPaginatedRow(row, payload, at, sessionId, seen)
      : readLegacyRow(row, payload, at, sessionId, lineIndex, seen);

    if (entries.length > 0) {
      session.entries.push(...entries);
      session.start = Math.min(session.start, at);
      session.end = Math.max(session.end, at);
    }
  }

  return broken;
}

function isCodexSubagent(payload: Record<string, unknown>): boolean {
  if (payload.thread_source === 'subagent') return true;
  if (isObject(payload.source) && 'subagent' in payload.source) return true;
  return false;
}

function markMessageSeen(
  seen: SeenState,
  sessionId: string,
  kind: 'prompt' | 'reply',
  at: number,
  text: string,
  via: MessageEvent,
): boolean {
  const key = `${sessionId}:${kind}:${text}`;
  const prev = seen.recentText.get(key);
  // The same text from the same kind of event is a real repeat, such as "continue" sent twice.
  if (prev !== undefined && prev.via !== via && Math.abs(at - prev.at) <= DEDUP_WINDOW_MS) {
    seen.recentText.delete(key);
    return false;
  }
  seen.recentText.set(key, { at, via });
  return true;
}

function readPaginatedRow(
  row: CodexRow,
  payload: Record<string, unknown> | undefined,
  at: number,
  sessionId: string,
  seen: SeenState,
): ExtractEntry[] {
  if (row.type !== 'event_msg' || !payload || payload.type !== 'item_completed') return [];
  const item = isObject(payload.item) ? payload.item : undefined;
  if (!item) return [];

  const itemId = stringOf(item.id);
  if (itemId) {
    const key = `${sessionId}:item:${itemId}`;
    if (seen.ids.has(key)) return [];
    seen.ids.add(key);
  }

  const itemType = stringOf(item.type);
  if (itemType === 'UserMessage') {
    const text = cleanUserPrompt(extractContentText(item.content));
    return text && markMessageSeen(seen, sessionId, 'prompt', at, text, 'item')
      ? [{ kind: 'prompt', at, text }]
      : [];
  }
  if (itemType === 'AgentMessage') {
    const text = extractContentText(item.content).trim();
    return text && markMessageSeen(seen, sessionId, 'reply', at, text, 'item')
      ? [{ kind: 'reply', at, text }]
      : [];
  }
  if (itemType === 'CommandExecution') {
    const status = stringOf(item.status);
    if (status === 'declined' || status === 'refused') return [];
    const cmd = extractCommand(item.command, item.parsed_cmd);
    return cmd ? [{ kind: 'command', at, text: shortenCommand(cmd) }] : [];
  }
  if (itemType === 'FileChange') {
    const status = stringOf(item.status);
    if (status === 'failed' || status === 'declined' || status === 'refused') return [];
    return extractChangedFiles(item.changes).map((path) => ({ kind: 'file', at, text: path }));
  }
  return [];
}

function readLegacyRow(
  row: CodexRow,
  payload: Record<string, unknown> | undefined,
  at: number,
  sessionId: string,
  lineIndex: number,
  seen: SeenState,
): ExtractEntry[] {
  if (!payload) return [];

  // Legacy Codex sessions may still emit item_completed in transitional versions.
  if (row.type === 'event_msg' && payload.type === 'item_completed') {
    return readPaginatedRow(row, payload, at, sessionId, seen);
  }

  if (row.type === 'event_msg') {
    const eventType = stringOf(payload.type);

    if (eventType === 'user_message') {
      const raw = stringOf(payload.message) || extractContentText(payload.content);
      const text = cleanUserPrompt(raw);
      return text && markMessageSeen(seen, sessionId, 'prompt', at, text, 'legacy')
        ? [{ kind: 'prompt', at, text }]
        : [];
    }
    if (eventType === 'agent_message') {
      const raw = stringOf(payload.message) || extractContentText(payload.content);
      const text = raw.trim();
      return text && markMessageSeen(seen, sessionId, 'reply', at, text, 'legacy')
        ? [{ kind: 'reply', at, text }]
        : [];
    }
    if (eventType === 'patch_apply_end') {
      if (payload.success === false) return [];
      const callId = stringOf(payload.call_id) || `${lineIndex}`;
      const key = `${sessionId}:patch:${callId}`;
      if (seen.ids.has(key)) return [];
      seen.ids.add(key);
      return extractChangedFiles(payload.changes).map((path) => ({ kind: 'file', at, text: path }));
    }
    return [];
  }

  if (row.type === 'response_item') {
    const payloadType = stringOf(payload.type);
    if (payloadType === 'function_call') {
      const name = stringOf(payload.name);
      if (!SHELL_TOOLS.has(name)) return [];
      const callId = stringOf(payload.call_id) || stringOf(payload.id) || `${at}:${lineIndex}`;
      const key = `${sessionId}:fc:${callId}`;
      if (seen.ids.has(key)) return [];
      seen.ids.add(key);
      const cmd = extractFunctionCallCommand(payload.arguments);
      return cmd ? [{ kind: 'command', at, text: shortenCommand(cmd) }] : [];
    }
    if (payloadType === 'local_shell_call') {
      const callId = stringOf(payload.call_id) || stringOf(payload.id) || `${at}:${lineIndex}`;
      const key = `${sessionId}:lsc:${callId}`;
      if (seen.ids.has(key)) return [];
      seen.ids.add(key);
      const action = isObject(payload.action) ? payload.action : undefined;
      const cmd = extractCommand(action?.command, undefined);
      return cmd ? [{ kind: 'command', at, text: shortenCommand(cmd) }] : [];
    }
  }
  return [];
}

function extractContentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts: string[] = [];
  for (const block of content) {
    if (typeof block === 'string') {
      parts.push(block);
    } else if (isObject(block)) {
      const type = stringOf(block.type).toLowerCase();
      if ((!type || type === 'text' || type === 'input_text' || type === 'output_text') && typeof block.text === 'string') {
        parts.push(block.text);
      }
    }
  }
  return parts.join('\n');
}

function cleanUserPrompt(raw: string): string {
  const text = raw
    .replace(/<environment_context>[\s\S]*?<\/environment_context>/g, '')
    .replace(/<user_instructions>[\s\S]*?<\/user_instructions>/g, '')
    .replace(/<turn_aborted>[\s\S]*?<\/turn_aborted>/g, '')
    .trim();
  if (!text || /^<(environment_context|user_instructions|turn_aborted|permissions)\b/.test(text)) {
    return '';
  }
  return text;
}

function extractCommand(command: unknown, parsedCmd: unknown): string {
  if (typeof command === 'string' && command.trim()) return command.trim();
  if (Array.isArray(command)) {
    const parts = command.filter((part): part is string => typeof part === 'string');
    if (parts.length === 3 && /(?:^|\/)(?:bash|zsh|sh)$/.test(parts[0]!) && /^-[a-z]*c$/i.test(parts[1]!)) {
      return parts[2]!.trim();
    }
    if (parts.length > 0) return parts.join(' ').trim();
  }
  if (Array.isArray(parsedCmd)) {
    const cmds = parsedCmd
      .filter((entry): entry is Record<string, unknown> => isObject(entry))
      .map((entry) => stringOf(entry.cmd))
      .filter(Boolean);
    if (cmds.length > 0) return cmds.join(' && ').trim();
  }
  return '';
}

function extractFunctionCallCommand(args: unknown): string {
  let parsed: Record<string, unknown> | undefined;
  if (typeof args === 'string') {
    try {
      const value: unknown = JSON.parse(args);
      if (isObject(value)) parsed = value;
    } catch {
      return '';
    }
  } else if (isObject(args)) {
    parsed = args;
  }
  if (!parsed) return '';
  return extractCommand(parsed.cmd ?? parsed.command, undefined);
}

function extractChangedFiles(changes: unknown): string[] {
  const paths: string[] = [];
  if (isObject(changes)) {
    for (const [path, detail] of Object.entries(changes)) {
      if (path) paths.push(path);
      if (isObject(detail) && typeof detail.move_path === 'string' && detail.move_path) {
        paths.push(detail.move_path);
      }
    }
  } else if (Array.isArray(changes)) {
    for (const entry of changes) {
      if (typeof entry === 'string' && entry) paths.push(entry);
      else if (isObject(entry) && typeof entry.path === 'string' && entry.path) paths.push(entry.path);
    }
  }
  return paths;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
