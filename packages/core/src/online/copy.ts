import { createHash } from 'node:crypto';
import type { InStatement, InValue } from '@libsql/client';
import { getTableName } from 'drizzle-orm';
import { deleteMeta, getMeta, metaKeys, setMeta } from '../daily/meta';
import type { connectDatabase } from '../db/client';
import { commits, days, loginTries, meta, projects, reports, sessions, workItems } from '../db/schema';

type Connection = ReturnType<typeof connectDatabase>;

/** In this order, because of the references between them. Login tries belong to a server, not to the log. */
const TABLES = [projects, sessions, commits, days, workItems, reports, meta].map(getTableName);
const OWN_TABLES = [...TABLES, getTableName(loginTries), '__drizzle_migrations'];

/** Settings of the online setup itself, which only one side has. */
const SETUP_KEYS: string[] = [metaKeys.copying, metaKeys.pageUrl, metaKeys.timeZone];

const ROWS_PER_READ = 50;
const BYTES_PER_WRITE = 500_000;

/**
 * - `empty`: nothing in it, or only empty evdnt tables.
 * - `log`: an evdnt log.
 * - `partial`: a copy that was stopped halfway.
 * - `other`: tables of another program.
 */
export type DatabaseContent = 'empty' | 'log' | 'partial' | 'other';

/** Looks at what is in a database, and changes nothing. */
export async function inspectDatabase(db: Connection): Promise<DatabaseContent> {
  const { rows } = await db.$client.execute(
    "select name from sqlite_master where type in ('table', 'view') and name not like 'sqlite\\_%' escape '\\' and name not like 'libsql\\_%' escape '\\'",
  );
  const names = rows.map((row) => String(row[0]));
  if (names.some((name) => !OWN_TABLES.includes(name))) return 'other';
  if (!names.some((name) => name !== '__drizzle_migrations')) return 'empty';
  // Another program can have a table called projects too.
  if (!TABLES.every((name) => names.includes(name))) return 'other';
  if ((await getMeta(db, metaKeys.copying)) !== undefined) return 'partial';
  return (await countLog(db)).days > 0 ? 'log' : 'empty';
}

export async function countLog(db: Connection): Promise<{ days: number; entries: number }> {
  const { rows } = await db.$client.execute(
    'select (select count(*) from days), (select count(*) from work_items)',
  );
  return { days: Number(rows[0]![0]), entries: Number(rows[0]![1]) };
}

/**
 * Copies a whole log into an empty database, or starts over after a copy that was stopped. Until
 * `checkCopy` has compared every row, a mark says that the copy is not finished.
 */
export async function copyLog(from: Connection, to: Connection, onRows: (count: number) => void = () => {}) {
  await setMeta(to, metaKeys.copying, new Date().toISOString());
  await to.$client.batch(
    [...TABLES].reverse().map((table) =>
      table === 'meta' ? { sql: 'delete from meta where key <> ? and key <> ?', args: [metaKeys.copying, metaKeys.pageUrl] } : `delete from ${table}`,
    ),
    'write',
  );
  let count = 0;
  for (const table of TABLES) {
    let batch: InStatement[] = [];
    let bytes = 0;
    const flush = async () => {
      if (batch.length > 0) await to.$client.batch(batch, 'write');
      count += batch.length;
      onRows(count);
      batch = [];
      bytes = 0;
    };
    for await (const { key, columns, values } of readRows(from, table)) {
      if (table === 'meta' && SETUP_KEYS.includes(key)) continue;
      const marks = columns.map(() => '?').join(', ');
      batch.push({ sql: `insert into ${table} (${columns.map((c) => `"${c}"`).join(', ')}) values (${marks})`, args: values });
      bytes += values.reduce<number>((sum, value) => sum + String(value).length, 0);
      if (bytes > BYTES_PER_WRITE || batch.length >= 200) await flush();
    }
    await flush();
  }
}

/** Compares every value of every row. Removes the mark and returns the number of rows if all are the same. */
export async function checkCopy(from: Connection, to: Connection): Promise<number | undefined> {
  let count = 0;
  for (const table of TABLES) {
    const [a, b] = await Promise.all([hashRows(from, table), hashRows(to, table)]);
    if (a.size !== b.size) return undefined;
    for (const [key, hash] of a) if (b.get(key) !== hash) return undefined;
    count += a.size;
  }
  await deleteMeta(to, metaKeys.copying);
  return count;
}

async function hashRows(db: Connection, table: string): Promise<Map<string, string>> {
  const hashes = new Map<string, string>();
  for await (const { key, columns, values } of readRows(db, table)) {
    if (table === 'meta' && SETUP_KEYS.includes(key)) continue;
    // By name, because two databases can have their columns in another order. The type counts too.
    const row = columns.map((name, i) => [name, typeof values[i], String(values[i])]).sort((x, y) => (x[0]! < y[0]! ? -1 : 1));
    hashes.set(key, createHash('sha256').update(JSON.stringify(row)).digest('hex'));
  }
  return hashes;
}

async function* readRows(db: Connection, table: string) {
  const keyColumn = table === 'meta' ? 'key' : 'id';
  let last = '';
  for (;;) {
    const { columns, rows } = await db.$client.execute({
      sql: `select * from ${table} where "${keyColumn}" > ? order by "${keyColumn}" limit ${ROWS_PER_READ}`,
      args: [last],
    });
    const position = columns.indexOf(keyColumn);
    for (const row of rows) {
      const values = columns.map((_, i) => row[i] as InValue);
      last = String(values[position]);
      yield { key: last, columns, values };
    }
    if (rows.length < ROWS_PER_READ) return;
  }
}
