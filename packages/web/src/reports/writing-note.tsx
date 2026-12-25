import type { ReportReply } from '@evdnt/server/types';
import { LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';

interface WritingNoteProps {
  writing: ReportReply['writing'];
  isOutdated: boolean;
  isEdited: boolean;
  /** Writes the report again. */
  onRetry: () => void;
}

/** What is happening with the text of the report, if anything. */
export function WritingNote({ writing, isOutdated, isEdited, onRetry }: WritingNoteProps) {
  if (writing.state === 'running') {
    return (
      <Note>
        <LoaderCircle size={20} strokeWidth={1.75} className="shrink-0 animate-spin text-primary" aria-hidden />
        <p className="flex-1">
          Writing the report. This takes about half a minute, and it goes on when you leave this page.
        </p>
      </Note>
    );
  }
  if (writing.state === 'requested') {
    return (
      <Note>
        <p>Your request is saved. The report will be ready after the next evdnt on your laptop.</p>
      </Note>
    );
  }
  if (writing.state === 'failed') {
    return (
      <Note>
        <p className="min-w-0 flex-1 break-words">
          <span className="font-semibold text-destructive">The report was not written.</span> {writing.reason}
        </p>
        <Button onClick={onRetry}>Try again</Button>
      </Note>
    );
  }
  if (!isOutdated) return null;
  return (
    <Note>
      <p className="flex-1">
        There is new or changed work since this report was written.
        {isEdited && ' A new report would replace your edits.'}
      </p>
      <Button onClick={onRetry}>Regenerate</Button>
    </Note>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-muted px-[18px] py-3.5">
      {children}
    </div>
  );
}
