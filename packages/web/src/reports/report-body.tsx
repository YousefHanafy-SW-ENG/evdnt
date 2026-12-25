import type { Report, ReportHighlight, ReportPeriod, ReportReply } from '@evdnt/server/types';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ProjectDot } from '@/components/project-dot';
import { plural } from '@/lib/dates';
import { projectColor } from '@/lib/project-color';

export function Headline({ children }: { children: ReactNode }) {
  return (
    <h1 className="mt-7 text-[44px] leading-[1.12] font-semibold tracking-[-.03em] break-words phone:text-[29px]">
      {children}
    </h1>
  );
}

/** How the work is divided between the projects. The text under the bar says the same. */
export function ProjectBar({ data: { projects, items } }: { data: ReportReply }) {
  return (
    <>
      <div aria-hidden className="mt-8 flex h-4 gap-1 overflow-hidden rounded-lg">
        {projects.map(({ project, items: count }) => (
          <span key={project.id} style={{ flex: `${count} 1 0`, background: projectColor(project) }} />
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1.5 text-[15px] text-muted-foreground">
        {projects.map(({ project, items: count }) => (
          <span key={project.id} className="flex items-center gap-2">
            <ProjectDot project={project} />
            {project.name} {count}
          </span>
        ))}
        <span className="ml-auto">{plural(items, 'piece', 'pieces')} of work</span>
      </div>
    </>
  );
}

export function ReportBody({ report, period }: { report: Report; period: ReportPeriod }) {
  return (
    <>
      {report.highlights.length > 0 && (
        <Section title="Highlights">
          <ol className="rounded-2xl border bg-card p-1.5 shadow-panel">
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
          <p className="text-[17px] break-words whitespace-pre-line">{report.learned}</p>
        </Section>
      )}
      {report.next && (
        <Section title={`Next ${period}`}>
          <p className="text-[17px] break-words whitespace-pre-line">{report.next}</p>
        </Section>
      )}
    </>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="mt-10 mb-2.5 text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Highlight({ highlight: { itemId, project, title, text, date } }: { highlight: ReportHighlight }) {
  const content = (
    <>
      <ProjectDot project={project} />
      <span className="flex min-w-0 flex-1 flex-col break-words">
        <span className="font-semibold">{title}</span>
        <span className="text-muted-foreground">{text}</span>
      </span>
    </>
  );
  const look = 'flex items-center gap-3.5 rounded-xl px-3.5 py-3';
  // evdnt has written that day again, so there is no entry to open any more.
  if (!date) return <div className={look}>{content}</div>;
  return (
    <Link
      to={`/?month=${date.slice(0, 7)}&item=${itemId}`}
      className={`${look} transition-colors duration-100 hover:bg-accent`}
    >
      {content}
      <ChevronRight size={18} strokeWidth={1.75} className="shrink-0" aria-hidden />
    </Link>
  );
}
