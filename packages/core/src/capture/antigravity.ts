import { realpath, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aiFolder, expandHome } from '../home';
import { buildExtract, isEvdntRequest, isInside, listDir, shortenCommand, type ExtractEntry } from './helpers';
import { readLines } from './jsonl';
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

interface AntigravityRow {
  step_index?: number;
  source?: string;
  type?: string;
  status?: string;
  created_at?: string;
  timestamp?: string;
  content?: unknown;
  cwd?: unknown;
  workspace?: unknown;
  tool_calls?: unknown;
}

interface ConversationMeta {
  cwd: string;
  isSubagent: boolean;
}

interface AntigravityFile {
  path: string;
  sessionId: string;
  folder: number;
  createdAt: number;
  meta?: ConversationMeta;
}

interface Place {
  folder: number;
  cwd: string;
  hasMetadata: boolean;
  paths: Set<string>;
}

interface Session {
  id: string;
  place: Place;
  /** One of evdnt's own AI calls. */
  isOwn?: boolean;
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

const FILE_TOOLS = new Set([
  'write_file',
  'edit_file',
  'write_to_file',
  'replace_file_content',
  'multi_replace_file_content',
  'notebook_edit',
  'sed_file',
]);

/**
 * Reads Antigravity CLI and desktop/IDE transcripts from `<folder>/brain/<id>/.system_generated/logs/transcript.jsonl`
 * and workspace metadata from `<folder>/conversation_summaries.db` (opened strictly read-only via `node:sqlite`).
 */
export class AntigravitySource implements SessionSource {
  readonly tool = 'antigravity';
  readonly #folders: SourceFolder[];
  readonly #extracts = new WeakMap<SessionInfo, SessionExtract>();

  constructor(folders: SourceFolder[]) {
    this.#folders = folders.map((f) => ({ ...f, path: expandHome(f.path) }));
  }

  async detect(): Promise<SourceFolder[]> {
    const found = await Promise.all(
      this.#folders.map(async (f) => {
        const hasBrain = await stat(join(f.path, 'brain')).then((s) => s.isDirectory(), () => false);
        if (hasBrain) return true;
        return stat(join(f.path, 'conversation_summaries.db')).then((s) => s.isFile(), () => false);
      }),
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
    const seen = new Set<string>();
    let brokenLines = 0;

    for (const file of files) {
      if (file.meta?.isSubagent) continue;
      try {
        brokenLines += await readAntigravityTranscript(file, window, sessions, seen);
      } catch {
        unreadable.push(file.path);
      }
    }

    const ownFolders = [aiFolder(), await realpath(aiFolder()).catch(aiFolder)];
    const reportedMissingCwd = new Set<string>();
    const groups = new Map<string, SessionInfo[]>();
    for (const [group, list] of sessions.groups) {
      const result: SessionInfo[] = [];
      for (const session of list.values()) {
        if (session.entries.length === 0) continue;
        // evdnt's own calls, which can have no project folder at all. Checked first, so they are
        // never reported as unreadable either.
        if (session.isOwn) continue;
        const { cwd, folder, hasMetadata, paths } = session.place;
        if (!cwd) {
          // A conversation recorded in conversation_summaries.db with empty workspace_uris is a
          // workspace-less chat (such as a general or voice chat), not an unreadable file.
          if (!hasMetadata) {
            for (const path of paths) {
              if (!reportedMissingCwd.has(path)) {
                reportedMissingCwd.add(path);
                unreadable.push(`${path} (missing workspace metadata)`);
              }
            }
          }
          continue;
        }
        if (ownFolders.some((own) => isInside(own, cwd))) continue;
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
        this.#extracts.set(info, buildExtract(entries, cwd, 'Antigravity: '));
        result.push(info);
      }
      result.sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime());
      if (result.length > 0) groups.set(group, result);
    }
    return { groups, brokenLines, unreadable };
  }

  async #findFiles(since: Date, unreadable: string[]): Promise<AntigravityFile[]> {
    const files = new Map<string, AntigravityFile>();
    for (const [folder, { path }] of this.#folders.entries()) {
      const metadata = await readSummariesMeta(join(path, 'conversation_summaries.db'), unreadable);
      const brainRoot = join(path, 'brain');
      for (const conversationId of await listDir(brainRoot, unreadable)) {
        const logsDir = join(brainRoot, conversationId, '.system_generated', 'logs');
        const transcriptPath = await findTranscriptFile(logsDir);
        if (!transcriptPath) continue;
        try {
          const real = await realpath(transcriptPath);
          const info = await stat(real);
          if (files.has(real) || !info.isFile() || info.mtime < since) continue;
          files.set(real, {
            path: real,
            sessionId: conversationId,
            folder,
            createdAt: info.birthtimeMs,
            meta: metadata.get(conversationId),
          });
        } catch {
          unreadable.push(transcriptPath);
        }
      }
    }
    return [...files.values()].sort(
      (a, b) => a.createdAt - b.createdAt || a.sessionId.localeCompare(b.sessionId),
    );
  }
}

async function findTranscriptFile(logsDir: string): Promise<string | undefined> {
  for (const name of ['transcript.jsonl', 'transcript_full.jsonl']) {
    const candidate = join(logsDir, name);
    const exists = await stat(candidate).then((s) => s.isFile(), () => false);
    if (exists) return candidate;
  }
  return undefined;
}

async function readSummariesMeta(
  dbPath: string,
  unreadable: string[],
): Promise<Map<string, ConversationMeta>> {
  const result = new Map<string, ConversationMeta>();
  const exists = await stat(dbPath).then((s) => s.isFile(), () => false);
  if (!exists) return result;

  let db: { prepare: (sql: string) => { all: () => Record<string, unknown>[] }; close: () => void } | undefined;
  try {
    // Keep the `node:` prefix verbatim: `node:sqlite` is scheme-only and bundlers strip literal `node:` imports.
    const sqliteModule: string = 'node:sqlite';
    const { DatabaseSync } = (await import(sqliteModule)) as typeof import('node:sqlite');
    db = new DatabaseSync(dbPath, { readOnly: true, timeout: 5000 });
    const infoRows = db.prepare('PRAGMA table_info(conversation_summaries)').all();
    const columns = new Set(infoRows.map((r) => String(r.name ?? '')));
    if (!columns.has('conversation_id') || !columns.has('workspace_uris')) {
      unreadable.push(`${dbPath} (incompatible conversation_summaries schema)`);
      return result;
    }

    const extras = [
      columns.has('parent_conversation_id') ? 'parent_conversation_id' : "'' AS parent_conversation_id",
      columns.has('nesting_depth') ? 'nesting_depth' : '0 AS nesting_depth',
      columns.has('non_top_level') ? 'non_top_level' : '0 AS non_top_level',
      columns.has('spawner_conversation_id') ? 'spawner_conversation_id' : "'' AS spawner_conversation_id",
    ];
    const query = `SELECT conversation_id, workspace_uris, ${extras.join(', ')} FROM conversation_summaries`;
    const rows = db.prepare(query).all();
    for (const row of rows) {
      const id = String(row.conversation_id ?? '').trim();
      if (!id) continue;
      const cwd = parseWorkspaceUris(String(row.workspace_uris ?? ''));
      const parentId = String(row.parent_conversation_id ?? '').trim();
      const nestingDepth = Number(row.nesting_depth ?? 0);
      const nonTopLevel = Number(row.non_top_level ?? 0);
      const spawnerId = String(row.spawner_conversation_id ?? '').trim();
      const isSubagent = Boolean(parentId) || nestingDepth > 0 || nonTopLevel !== 0 || Boolean(spawnerId);
      result.set(id, { cwd, isSubagent });
    }
  } catch {
    unreadable.push(dbPath);
  } finally {
    db?.close();
  }
  return result;
}

function parseWorkspaceUris(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let candidates: string[] = [];
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        candidates = parsed.filter((item): item is string => typeof item === 'string');
      }
    } catch {
      return '';
    }
  } else {
    candidates = [trimmed];
  }
  for (const candidate of candidates) {
    const path = uriToPath(candidate);
    if (path) return path;
  }
  return '';
}

function uriToPath(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('file://')) {
    try {
      return fileURLToPath(trimmed);
    } catch {
      return '';
    }
  }
  return trimmed.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(trimmed) ? trimmed : '';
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

async function readAntigravityTranscript(
  file: AntigravityFile,
  window: TimeWindow,
  sessions: SessionGroups,
  seen: Set<string>,
): Promise<number> {
  const place = sessions.places.get(file.sessionId) ?? {
    folder: file.folder,
    cwd: file.meta?.cwd ?? '',
    hasMetadata: file.meta !== undefined,
    paths: new Set<string>(),
  };
  place.paths.add(file.path);
  if (file.meta !== undefined) place.hasMetadata = true;
  if (!place.cwd && file.meta?.cwd) place.cwd = file.meta.cwd;
  place.folder = Math.min(place.folder, file.folder);
  sessions.places.set(file.sessionId, place);

  let broken = 0;
  for await (const line of readLines(file.path)) {
    let row: AntigravityRow;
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

    if (!place.cwd) {
      const inlineCwd =
        typeof row.cwd === 'string'
          ? uriToPath(row.cwd)
          : typeof row.workspace === 'string'
            ? uriToPath(row.workspace)
            : '';
      if (inlineCwd) place.cwd = inlineCwd;
    }

    const at = Date.parse(row.created_at ?? row.timestamp ?? '');
    if (!(at >= window.start.getTime() && at < window.end.getTime())) continue;

    if (typeof row.step_index === 'number') {
      const key = `${file.sessionId}:step:${row.step_index}`;
      if (seen.has(key)) continue;
      seen.add(key);
    }

    const session = sessionOf(sessions, sessions.groupOf(at), file.sessionId, place);
    session.rawBytes += Buffer.byteLength(line) + 1;

    const entries = readRow(row, at);
    // Any kind of input counts here, because a call made through stream-json may not be marked as
    // typed by the user.
    if (row.type === 'USER_INPUT' && typeof row.content === 'string' && isEvdntRequest(cleanUserInput(row.content))) {
      session.isOwn = true;
    }
    if (entries.length > 0) {
      session.entries.push(...entries);
      session.start = Math.min(session.start, at);
      session.end = Math.max(session.end, at);
    }
  }
  return broken;
}

function readRow(row: AntigravityRow, at: number): ExtractEntry[] {
  if (row.type === 'USER_INPUT') {
    if (row.source && row.source !== 'USER_EXPLICIT') return [];
    if (typeof row.content !== 'string') return [];
    const text = cleanUserInput(row.content);
    return text ? [{ kind: 'prompt', at, text }] : [];
  }

  if (row.type === 'PLANNER_RESPONSE') {
    const entries: ExtractEntry[] = [];
    if (typeof row.content === 'string' && row.content.trim()) {
      entries.push({ kind: 'reply', at, text: row.content.trim() });
    }
    if (Array.isArray(row.tool_calls)) {
      for (const call of row.tool_calls) {
        if (typeof call !== 'object' || call === null) continue;
        const { name, args } = call as { name?: unknown; args?: unknown };
        if (typeof name !== 'string' || typeof args !== 'object' || args === null) continue;
        const params = args as Record<string, unknown>;
        if (name === 'run_command' && typeof params.CommandLine === 'string' && params.CommandLine.trim()) {
          entries.push({ kind: 'command', at, text: shortenCommand(params.CommandLine) });
        } else if (FILE_TOOLS.has(name)) {
          const path =
            firstString(params.Path, params.TargetFile, params.NotebookPath, params.path, params.file_path);
          if (path) entries.push({ kind: 'file', at, text: path });
        }
      }
    }
    return entries;
  }

  return [];
}

function cleanUserInput(raw: string): string {
  // Antigravity wraps prompts with <USER_REQUEST>...</USER_REQUEST> plus metadata blocks.
  const outer = /<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(raw);
  let text = outer
    ? outer[1]!
    : raw
        .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/g, '')
        .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/g, '');

  // Harness integrations (such as T3 Code) may wrap the prompt again in <user_request>.
  const inner = /<user_request>([\s\S]*?)<\/user_request>/.exec(text);
  if (inner) {
    text = inner[1]!;
  } else {
    text = text
      .replace(/<t3_code_instructions>[\s\S]*?<\/t3_code_instructions>/g, '')
      .replace(/<runtime_info>[\s\S]*?<\/runtime_info>/g, '');
  }
  return text.trim();
}

function firstString(...values: unknown[]): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}
