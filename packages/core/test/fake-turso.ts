import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';

type Value = { type: 'null' | 'integer' | 'float' | 'text' | 'blob'; value?: string | number; base64?: string };
interface Stmt { sql?: string; sql_id?: number; args?: Value[]; want_rows?: boolean }
interface Condition { type: string; step?: number; cond?: Condition; conds?: Condition[] }
interface StreamRequest { type: string; sql?: string; sql_id?: number; stmt?: Stmt; batch?: { steps: { condition?: Condition; stmt: Stmt }[] } }
interface Stream { db: DatabaseSync; sql: Map<number, string> }

const decode = ({ type, value, base64 }: Value): SQLInputValue =>
  type === 'null' ? null : type === 'integer' ? BigInt(value!) : type === 'blob' ? Buffer.from(base64!, 'base64') : value!;
const encode = (value: unknown): Value =>
  value === null
    ? { type: 'null' }
    : typeof value === 'bigint'
      ? { type: 'integer', value: String(value) }
      : typeof value === 'number'
        ? { type: 'float', value }
        : { type: 'text', value: String(value) };

/** An online database in a temporary file, with the HTTP protocol of Turso (Hrana 3, JSON). */
export async function fakeTurso(token = 'fake-token') {
  const folder = mkdtempSync(join(tmpdir(), 'evdnt-turso-'));
  const streams = new Map<string, Stream>();
  let count = 0;
  const state = { requests: 0, isOffline: false, token, beforeRequest: (_n: number) => {} };

  const execute = (stream: Stream, stmt: Stmt) => {
    const statement = stream.db.prepare(stmt.sql ?? stream.sql.get(stmt.sql_id!)!);
    statement.setReadBigInts(true);
    const args = (stmt.args ?? []).map(decode);
    const cols = statement.columns().map(({ name, type }) => ({ name, decltype: type }));
    if (cols.length === 0) {
      const { changes, lastInsertRowid } = statement.run(...args);
      return { cols, rows: [], affected_row_count: Number(changes), last_insert_rowid: String(lastInsertRowid) };
    }
    statement.setReturnArrays(true);
    const rows = (statement.all(...args) as unknown as unknown[][]).map((row) => row.map(encode));
    return { cols, rows, affected_row_count: 0 };
  };
  const answer = (stream: Stream, request: StreamRequest): object => {
    if (request.type === 'execute') return { result: execute(stream, request.stmt!) };
    if (request.type === 'store_sql') stream.sql.set(request.sql_id!, request.sql!);
    if (request.type === 'close_sql') stream.sql.delete(request.sql_id!);
    if (request.type === 'sequence') stream.db.exec(request.sql ?? stream.sql.get(request.sql_id!)!);
    if (request.type === 'get_autocommit') return { is_autocommit: !stream.db.isTransaction };
    if (request.type !== 'batch') return {};
    const steps = request.batch!.steps;
    const results: unknown[] = steps.map(() => null);
    const errors: unknown[] = steps.map(() => null);
    const holds = (c?: Condition): boolean =>
      !c || (c.type === 'ok' ? results[c.step!] !== null
        : c.type === 'error' ? errors[c.step!] !== null
        : c.type === 'not' ? !holds(c.cond)
        : c.type === 'and' ? c.conds!.every(holds)
        : c.type === 'or' ? c.conds!.some(holds)
        : !stream.db.isTransaction);
    steps.forEach(({ condition, stmt }, i) => {
      if (!holds(condition)) return;
      try {
        results[i] = execute(stream, stmt);
      } catch (error) {
        errors[i] = { message: (error as Error).message, code: 'SQLITE_ERROR' };
      }
    });
    return { result: { step_results: results, step_errors: errors } };
  };
  const read = async (request: IncomingMessage) => {
    let body = '';
    for await (const chunk of request) body += String(chunk);
    return JSON.parse(body) as { baton?: string; requests: StreamRequest[] };
  };

  const server = createServer(async (request, reply) => {
    state.requests++;
    if (request.method === 'POST') state.beforeRequest(state.requests);
    if (state.isOffline) return void request.socket.destroy();
    if (request.url === '/v3-protobuf') return void reply.writeHead(404).end();
    if (request.headers.authorization !== `Bearer ${state.token}` && request.method === 'POST') {
      return void reply.writeHead(401).end('Unauthorized');
    }
    if (request.method === 'GET') return void reply.end('ok');
    const { baton, requests } = await read(request);
    const id = baton ?? String(++count);
    if (!baton) {
      const db = new DatabaseSync(join(folder, 'online.db'), { timeout: 5000 });
      streams.set(id, { db, sql: new Map() });
    }
    const stream = streams.get(id)!;
    let isClosed = false;
    const results = requests.map((r) => {
      if (r.type === 'close') isClosed = true;
      try {
        return { type: 'ok', response: { type: r.type, ...answer(stream, r) } };
      } catch (error) {
        return { type: 'error', error: { message: (error as Error).message, code: 'SQLITE_ERROR' } };
      }
    });
    if (isClosed) {
      stream.db.close();
      streams.delete(id);
    }
    reply.setHeader('content-type', 'application/json');
    reply.end(JSON.stringify({ baton: isClosed ? null : id, base_url: null, results }));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return Object.assign(state, {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      for (const { db } of streams.values()) db.close();
      rmSync(folder, { recursive: true, force: true });
    },
  });
}
