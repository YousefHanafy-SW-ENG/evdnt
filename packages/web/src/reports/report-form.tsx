import type { Report, ReportPatch, ReportPeriod } from '@evdnt/server/types';
import { useId, useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import { Field, INPUT } from '@/components/field';
import { LeaveGuard } from '@/components/leave-guard';
import { Button } from '@/components/ui/button';
import { useEditReport } from '@/lib/queries';

const toValues = ({ headline, highlights, learned, next }: Report) => ({
  headline,
  learned,
  next,
  /** The sentences by the id of their entry. */
  highlights: Object.fromEntries(highlights.map((h) => [h.itemId, h.text])),
});
type Values = ReturnType<typeof toValues>;

/** Only what changed, so that nothing else counts as edited. */
function changesOf(start: Values, values: Values): ReportPatch {
  const patch: ReportPatch = {};
  for (const name of ['headline', 'learned', 'next'] as const) {
    if (values[name].trim() !== start[name].trim()) patch[name] = values[name].trim();
  }
  const highlights = Object.entries(values.highlights)
    .map(([itemId, text]) => ({ itemId, text: text.trim() }))
    .filter(({ itemId, text }) => text !== start.highlights[itemId]?.trim());
  if (highlights.length > 0) patch.highlights = highlights;
  return patch;
}

interface ReportFormProps {
  report: Report;
  period: ReportPeriod;
  onDone: () => void;
}

export function ReportForm({ report, period, onDone }: ReportFormProps) {
  // Fixed when the form opens, so a refresh in the background cannot change what is being typed.
  const [{ start, highlights }] = useState(() => ({ start: toValues(report), highlights: report.highlights }));
  const [values, setValues] = useState(start);
  const [isAsking, setIsAsking] = useState(false);
  const edit = useEditReport();
  const id = useId();

  const patch = changesOf(start, values);
  const isChanged = Object.keys(patch).length > 0;
  const isHeadlineEmpty = values.headline.trim() === '';
  const set = (change: Partial<Values>) => setValues((old) => ({ ...old, ...change }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isHeadlineEmpty || edit.isPending) return;
    if (!isChanged) return onDone();
    try {
      const { report: saved } = await edit.mutateAsync({ id: report.id, patch });
      const isRedacted = saved !== null && Object.keys(changesOf(toValues(saved), keepFilled(values))).length > 0;
      toast.success(isRedacted ? 'Saved, without the private details in it' : 'Saved');
      onDone();
    } catch (error) {
      toast.error(`Not saved. ${(error as Error).message}`);
    }
  };

  const area = `${INPUT} field-sizing-content resize-y`;
  return (
    <form onSubmit={submit} className="flex flex-col gap-[18px]">
      <h1 className="text-[26px] leading-[1.2] font-semibold tracking-[-.015em]">Edit report</h1>
      <Field label="Headline" htmlFor={`${id}headline`}>
        <textarea
          id={`${id}headline`}
          autoFocus
          rows={2}
          maxLength={500}
          value={values.headline}
          onChange={(event) => set({ headline: event.target.value })}
          aria-invalid={isHeadlineEmpty}
          aria-describedby={isHeadlineEmpty ? `${id}error` : undefined}
          className={area}
        />
        {isHeadlineEmpty && (
          <p id={`${id}error`} className="mt-1 text-sm text-destructive">
            A report needs a headline.
          </p>
        )}
      </Field>
      {highlights.length > 0 && (
        <fieldset className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <legend className="sr-only">Highlights</legend>
          <p className="text-sm text-muted-foreground">Highlights. Empty one to take it out of the report.</p>
          {highlights.map(({ itemId, title }) => (
            <Field key={itemId} label={title} htmlFor={id + itemId}>
              <textarea
                id={id + itemId}
                rows={2}
                maxLength={2000}
                value={values.highlights[itemId]}
                onChange={(event) => set({ highlights: { ...values.highlights, [itemId]: event.target.value } })}
                className={area}
              />
            </Field>
          ))}
        </fieldset>
      )}
      <Field label="What I learned" htmlFor={`${id}learned`}>
        <textarea
          id={`${id}learned`}
          rows={3}
          maxLength={20_000}
          value={values.learned}
          onChange={(event) => set({ learned: event.target.value })}
          className={area}
        />
      </Field>
      <Field label={`Next ${period}`} htmlFor={`${id}next`}>
        <textarea
          id={`${id}next`}
          rows={3}
          maxLength={20_000}
          value={values.next}
          onChange={(event) => set({ next: event.target.value })}
          className={area}
        />
      </Field>
      <div className="flex gap-2 phone:*:flex-1">
        <Button type="submit" variant="default" disabled={isHeadlineEmpty || edit.isPending}>
          {edit.isPending ? 'Saving' : 'Save'}
        </Button>
        <Button onClick={() => (isChanged ? setIsAsking(true) : onDone())}>Cancel</Button>
      </div>
      <LeaveGuard
        isChanged={isChanged}
        isAsking={isAsking}
        text="Your changes to this report will be lost."
        onKeep={() => setIsAsking(false)}
        onDiscard={onDone}
      />
    </form>
  );
}

/** Without the highlights that were emptied, because the saved report no longer has them. */
const keepFilled = (values: Values): Values => ({
  ...values,
  highlights: Object.fromEntries(Object.entries(values.highlights).filter(([, text]) => text.trim() !== '')),
});
