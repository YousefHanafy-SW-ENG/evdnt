import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { commits, days, openDatabase, projects, workItems, type Database } from '@evdnt/core';

export async function createDatabase() {
  const folder = mkdtempSync(join(tmpdir(), 'evdnt-server-'));
  const url = pathToFileURL(join(folder, 'test.db')).href;
  const db = await openDatabase({ url });
  return {
    db,
    url,
    folder,
    remove() {
      db.$client.close();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}

type NewItem = Partial<typeof workItems.$inferInsert> & { title: string; lastDate: string };

/** Adds one project with its days, entries and commits. */
export async function addProject(
  db: Database,
  name: string,
  items: NewItem[],
  over: Partial<typeof projects.$inferInsert> = {},
) {
  const [project] = await db
    .insert(projects)
    .values({ name, repoKey: `github.com/me/${name}`, ...over })
    .returning();
  const projectId = project!.id;
  const ids: Record<string, string> = {};
  for (const item of items) {
    const firstDate = item.firstDate ?? item.lastDate;
    for (const date of new Set([firstDate, item.lastDate])) {
      await db.insert(days).values({ date, projectId, summaryMd: `${name} ${date}` }).onConflictDoNothing();
    }
    const list = await db.select().from(days);
    const day = list.find((d) => d.date === firstDate && d.projectId === projectId)!;
    const row = { type: 'Feature', ...item, firstDate, projectId, dayId: day.id };
    const [saved] = await db.insert(workItems).values(row).returning();
    ids[item.title] = saved!.id;
  }
  return { id: projectId, ids };
}

export async function addCommit(db: Database, projectId: string, at: string) {
  const committedAt = new Date(at);
  const numbers = { filesChanged: 1, insertions: 1, deletions: 1 };
  await db.insert(commits).values({ projectId, sha: at, committedAt, message: 'x', ...numbers });
}
