import { eq } from 'drizzle-orm';
import type { Database } from '../db/client';
import { commits, days, projects, reports, sessions, workItems } from '../db/schema';
import { loadPeriodWork } from '../reports/work';
import { commitKey } from './inputs';
import { deleteMeta, getMeta, listMeta, metaKeys, setMeta, type Transaction } from './meta';
import type { Project } from './projects';
import { parseParts } from './session-parts';

/**
 * Makes one project of two that are the same repo, all or nothing. The older one stays and gets
 * everything of the other one. No entry is dropped; a commit that both have is kept once.
 */
export async function joinProjects(db: Database, a: Project, b: Project, repoKey: string): Promise<Project> {
  const isOlder = a.createdAt < b.createdAt || (+a.createdAt === +b.createdAt && a.id < b.id);
  const [to, from] = isOlder ? [a, b] : [b, a];
  return db.transaction(async (tx) => {
    // The hash of a report names projects, and joining them is not new work.
    const upToDate = [];
    for (const report of await tx.select().from(reports)) {
      const target = { period: report.period, start: report.periodStart };
      if ((await loadPeriodWork(tx, target)).hash === report.sourceHash) upToDate.push({ id: report.id, target });
    }

    await moveSessions(tx, from.id, to.id);
    await moveCommits(tx, from.id, to.id);
    await moveDays(tx, from.id, to.id);
    await moveMeta(tx, from.id, to.id);
    await tx.update(workItems).set({ projectId: to.id }).where(eq(workItems.projectId, from.id));
    for (const { id, highlights } of await tx.select().from(reports)) {
      if (!highlights.some((h) => h.projectId === from.id)) continue;
      const moved = highlights.map((h) => (h.projectId === from.id ? { ...h, projectId: to.id } : h));
      await tx.update(reports).set({ highlights: moved }).where(eq(reports.id, id));
    }

    await tx.delete(projects).where(eq(projects.id, from.id));
    for (const old of [from.repoKey, to.repoKey]) {
      if (old !== repoKey) await setMeta(tx, metaKeys.oldAddress(old), to.id);
    }
    await deleteMeta(tx, metaKeys.oldAddress(repoKey));
    const [joined] = await tx
      .update(projects)
      .set({
        repoKey,
        name: [to, from].find(isRenamed)?.name ?? to.name,
        client: to.client ?? from.client,
        // Work of a hidden project must not show up because of this.
        hidden: to.hidden || from.hidden,
      })
      .where(eq(projects.id, to.id))
      .returning();

    for (const { id, target } of upToDate) {
      const { hash } = await loadPeriodWork(tx, target);
      await tx.update(reports).set({ sourceHash: hash }).where(eq(reports.id, id));
    }
    return joined!;
  });
}

/** Whether the user gave it a name, instead of the one from its address. */
function isRenamed({ name, repoKey }: Project): boolean {
  return repoKey.split(/[\\/]/).at(-1)!.toLowerCase() !== name.toLowerCase();
}

/** Only says where they belong; what was captured stays as it is. */
async function moveSessions(tx: Transaction, from: string, to: string) {
  for (const row of await tx.select().from(sessions)) {
    const parts = parseParts(row.extractText);
    const own = Object.values(parts).filter((part) => part.projectId === from);
    if (own.length === 0 && row.projectId !== from) continue;
    for (const part of own) part.projectId = to;
    const projectId = row.projectId === from ? to : row.projectId;
    const extractText = own.length > 0 ? JSON.stringify(parts) : row.extractText;
    await tx.update(sessions).set({ projectId, extractText }).where(eq(sessions.id, row.id));
  }
}

async function moveCommits(tx: Transaction, from: string, to: string) {
  const own = await tx.select().from(commits).where(eq(commits.projectId, to));
  const known = new Set(own.flatMap((c) => [c.sha, commitKey(c)]));
  for (const commit of await tx.select().from(commits).where(eq(commits.projectId, from))) {
    const isDouble = known.has(commit.sha) || known.has(commitKey(commit));
    if (isDouble) await tx.delete(commits).where(eq(commits.id, commit.id));
    else await tx.update(commits).set({ projectId: to }).where(eq(commits.id, commit.id));
  }
}

async function moveDays(tx: Transaction, from: string, to: string) {
  const own = new Map((await tx.select().from(days).where(eq(days.projectId, to))).map((d) => [d.date, d]));
  for (const day of await tx.select().from(days).where(eq(days.projectId, from))) {
    const same = own.get(day.date);
    if (!same) {
      await tx.update(days).set({ projectId: to }).where(eq(days.id, day.id));
      continue;
    }
    const summaryMd = [...new Set([same.summaryMd, day.summaryMd].filter(Boolean))].join('\n\n');
    await tx.update(days).set({ summaryMd }).where(eq(days.id, same.id));
    await tx.update(workItems).set({ dayId: same.id }).where(eq(workItems.dayId, day.id));
    await tx.delete(days).where(eq(days.id, day.id));
  }
}

async function moveMeta(tx: Transaction, from: string, to: string) {
  for (const name of ['saved', 'unfinished'] as const) {
    for (const [key, value] of await listMeta(tx, `${name}:`)) {
      const [, date = '', projectId] = key.split(':');
      if (projectId !== from) continue;
      await deleteMeta(tx, key);
      const target = metaKeys[name](date, to);
      const isTaken = (await getMeta(tx, target)) !== undefined;
      if (!isTaken) await setMeta(tx, target, value);
      // Both had work on this day, so neither hash is right for all of it.
      else if (name === 'saved') await deleteMeta(tx, target);
    }
  }
  const prefix = metaKeys.beforeMerge(from, '');
  for (const [key, value] of await listMeta(tx, prefix)) {
    await deleteMeta(tx, key);
    await setMeta(tx, metaKeys.beforeMerge(to, key.slice(prefix.length)), value);
  }
  for (const [key, value] of await listMeta(tx, metaKeys.repoFolder(''))) {
    if (value.includes(from)) await setMeta(tx, key, value.replace(from, to));
  }
  for (const [key, value] of await listMeta(tx, metaKeys.oldAddress(''))) {
    if (value === from) await setMeta(tx, key, to);
  }
}
