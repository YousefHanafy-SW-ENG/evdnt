import type { Report, ReportHighlight, ReportPeriod, ReportReply } from '@evdnt/server/types';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ProjectDot } from '@/components/project-dot';
import { plural } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';

export function Headline({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[clamp(32px,3.7vw,48px)] leading-[1.08] font-semibold tracking-[-0.035em] text-balance break-words phone:text-[29px]">
      {children}
    </h2>
  );
}

/** More entries than this get a bar instead of a block each, which would be too small to see. */
const MAX_BLOCKS = 80;

/** One block per entry in the color of its project, or a bar when there are many. */
export function ProjectBlocks({ data: { projects, items } }: { data: ReportReply }) {
  const label = `${plural(items, 'piece', 'pieces')} of work: ${projects.map(({ project, items: n }) => `${project.name} ${n}`).join(', ')}`;
  if (items > MAX_BLOCKS) {
    return (
      <div role="img" aria-label={label} className="flex h-[18px] gap-[3px]">
        {projects.map(({ project, items: count }) => (
          <span key={project.id} className="rounded-[5px]" style={{ flex: `${count} 1 0`, background: projectColor(project) }} />
        ))}
      </div>
    );
  }
  return (
    <div role="img" aria-label={label} className="flex gap-[3px]">
      {projects.flatMap(({ project, items: count }) =>
        Array.from({ length: count }, (_, i) => (
          <span
            key={`${project.id}-${i}`}
            className="aspect-square max-w-[18px] min-w-0 flex-[1_1_0] rounded-[5px]"
            style={{ background: projectColor(project) }}
          />
        )),
      )}
    </div>
  );
}

export function ReportBody({ report, period }: { report: Report; period: ReportPeriod }) {
  return (
    <>
      {report.highlights.length > 0 && (
        <Section title="Highlights">
          <ol className="flex flex-col">
            {report.highlights.map((highlight) => (
              <li key={highlight.itemId}>
                <Highlight highlight={highlight} />
              </li>
            ))}
          </ol>
        </Section>
      )}
      {report.learned && (
        <Section title="What I learned">
          <p className="max-w-[62ch] text-lg leading-[1.6] break-words whitespace-pre-line">{report.learned}</p>
        </Section>
      )}
      {report.next && (
        <Section title={`Next ${period}`}>
          <p className="max-w-[62ch] text-lg leading-[1.6] break-words whitespace-pre-line">{report.next}</p>
        </Section>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-2.5 text-base font-semibold">{title}</h3>
      {children}
    </section>
  );
}

function Highlight({ highlight: { itemId, project, title, text, date } }: { highlight: ReportHighlight }) {
  const content = (
    <>
      <span className="flex h-[25px] items-center self-start">
        <ProjectDot project={project} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col break-words">
        <span className="text-[17px] font-medium">{title}</span>
        <span className="text-muted-foreground">{text}</span>
      </span>
    </>
  );
  const look = 'flex gap-3.5 border-t py-3.5';
  // evdnt has written that day again, so there is no entry to open any more.
  if (!date) return <div className={look}>{content}</div>;
  return (
    <Link
      to={`/?month=${date.slice(0, 7)}&item=${itemId}`}
      className={`${look} group text-foreground`}
    >
      {content}
      <ChevronRight
        size={18}
        strokeWidth={1.7}
        className="shrink-0 self-center text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        aria-hidden
      />
    </Link>
  );
}
