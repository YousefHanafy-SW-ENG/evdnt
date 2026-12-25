import type { Database } from '../db/client';
import type { ReportRow } from './build';
import { periodEnd, periodName, rangeText, type ReportPeriod, type ReportTarget } from './periods';
import { visibleHighlights } from './view';
import { loadPeriodWork, type PeriodWork } from './work';

/** `1 to 22 December`. A period that is not over is shown up to its last day with work. */
export function reportRange(target: ReportTarget, { items, summaries }: PeriodWork, today: string): string {
  const end = periodEnd(target);
  const last = [...items.map(({ item }) => item.lastDate), ...summaries.map((s) => s.date)].sort().at(-1);
  return rangeText(target.start, end < today ? end : (last ?? today), today.slice(0, 4));
}

/** A report as markdown. The numbers are counted now, never by the AI. */
export async function reportMarkdown(db: Database, report: ReportRow, today: string): Promise<string> {
  const target = { period: report.period as ReportPeriod, start: report.periodStart };
  const work = await loadPeriodWork(db, target);
  const names = new Map(work.items.map(({ item, project }) => [item.projectId, project]));
  const counts = new Map<string, number>();
  for (const { item } of work.items) counts.set(item.projectId, (counts.get(item.projectId) ?? 0) + 1);
  const byProject = [...counts].sort((a, b) => b[1] - a[1]).map(([id, count]) => `${names.get(id)} ${count}`);
  const total = work.items.length;
  const isInProgress = periodEnd(target) >= today;

  const highlights = (await visibleHighlights(db, report)).map(({ title, text }) => `- **${title}**: ${text}`);
  const section = (title: string, text: string) => (text ? [`## ${title}`, text] : []);
  return [
    `# ${periodName(target)} report`,
    report.headline,
    `${reportRange(target, work, today)}${isInProgress ? ', still in progress' : ''}. ${total} ${total === 1 ? 'piece' : 'pieces'} of work: ${byProject.join(', ')}.`,
    ...section('Highlights', highlights.join('\n')),
    ...section('What I learned', report.learned),
    ...section(`Next ${report.period}`, report.next),
  ]
    .join('\n\n')
    .concat('\n');
}
