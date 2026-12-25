import type { ItemPatch, ItemType, WorkItem } from '@evdnt/server/types';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useBlocker } from 'react-router';
import { toast } from 'sonner';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useEditItem } from '@/lib/queries';
import { PanelActions, PanelBody } from './panel-layout';

const TYPES: ItemType[] = [
  'Feature',
  'Bug fix',
  'Performance',
  'Architecture',
  'Integration',
  'Refactor',
  'Other',
];

const LONG_FIELDS = [
  { name: 'problem', label: 'Problem', max: 20_000 },
  { name: 'whatIDid', label: 'What I did', max: 20_000 },
  { name: 'result', label: 'Result', max: 20_000 },
  { name: 'resumeBullet', label: 'Resume bullet', max: 2000 },
  { name: 'interviewQuestion', label: 'Good answer for this question', max: 1000 },
  { name: 'interviewStory', label: 'Interview story', max: 20_000 },
] as const;

/** Inputs hold text, so the lists are written with commas in here. */
export type FormValues = Record<
  'title' | 'type' | 'tech' | 'skills' | (typeof LONG_FIELDS)[number]['name'],
  string
>;

const toValues = (item: WorkItem): FormValues => ({
  title: item.title,
  type: item.type,
  problem: item.problem,
  whatIDid: item.whatIDid,
  result: item.result,
  resumeBullet: item.resumeBullet,
  interviewQuestion: item.interviewQuestion,
  interviewStory: item.interviewStory,
  tech: item.tech.join(', '),
  skills: item.skills.join(', '),
});

const toList = (text: string) => [...new Set(text.split(',').map((name) => name.trim()).filter(Boolean))];

/** Only the fields that changed. evdnt never writes over a field that was edited by hand. */
export function changesOf(start: FormValues, values: FormValues): ItemPatch {
  const names = (Object.keys(start) as (keyof FormValues)[]).filter((name) => {
    const isList = name === 'tech' || name === 'skills';
    const clean = (text: string) => (isList ? toList(text).join('\n') : text.trim());
    return clean(start[name]) !== clean(values[name]);
  });
  return Object.fromEntries(
    names.map((name) => [
      name,
      name === 'tech' || name === 'skills' ? toList(values[name]) : values[name].trim(),
    ]),
  );
}

interface ItemFormProps {
  item: WorkItem;
  top: ReactNode;
  /** After saving, or after giving up the changes. */
  onDone: () => void;
}

export function ItemForm({ item, top, onDone }: ItemFormProps) {
  // Fixed when the form opens, so a refresh in the background cannot change what is being typed.
  const [start] = useState(() => toValues(item));
  const [values, setValues] = useState(start);
  const [isAsking, setIsAsking] = useState(false);
  const edit = useEditItem();
  const id = useId();

  const changes = changesOf(start, values);
  const isChanged = Object.keys(changes).length > 0;
  const isTitleEmpty = values.title.trim() === '';
  const set = (name: keyof FormValues) => (event: { target: { value: string } }) =>
    setValues((old) => ({ ...old, [name]: event.target.value }));

  // Two ways to lose changes: another address inside the app, and leaving or reloading the page.
  const blocker = useBlocker(isChanged);
  useEffect(() => {
    if (!isChanged) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [isChanged]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isTitleEmpty || edit.isPending) return;
    if (!isChanged) return onDone();
    try {
      const saved = await edit.mutateAsync({ id: item.id, patch: changes });
      const isRedacted = Object.entries(changes).some(
        ([name, value]) => JSON.stringify(saved[name as keyof ItemPatch]) !== JSON.stringify(value),
      );
      toast.success(isRedacted ? 'Saved, without the private details in it' : 'Saved');
      onDone();
    } catch (error) {
      toast.error(`Not saved. ${(error as Error).message}`);
    }
  };

  const discard = () => {
    onDone();
    blocker.proceed?.();
  };
  const keepEditing = () => {
    setIsAsking(false);
    blocker.reset?.();
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <PanelBody>
        {top}
        <div className="mt-3 flex flex-col gap-[18px]">
          <Field label="Title" htmlFor={`${id}title`}>
            <input
              id={`${id}title`}
              autoFocus
              maxLength={300}
              value={values.title}
              onChange={set('title')}
              aria-invalid={isTitleEmpty}
              aria-describedby={isTitleEmpty ? `${id}error` : undefined}
              className={INPUT}
            />
            {isTitleEmpty && (
              <p id={`${id}error`} className="mt-1 text-sm text-destructive">
                An entry needs a title.
              </p>
            )}
          </Field>
          <Field label="Type" htmlFor={`${id}type`}>
            <select id={`${id}type`} value={values.type} onChange={set('type')} className={INPUT}>
              {[...new Set<string>([...TYPES, start.type])].map((type) => (
                <option key={type}>{type}</option>
              ))}
            </select>
          </Field>
          {LONG_FIELDS.map(({ name, label, max }) => (
            <Field key={name} label={label} htmlFor={id + name}>
              <textarea
                id={id + name}
                rows={3}
                maxLength={max}
                value={values[name]}
                onChange={set(name)}
                className={`${INPUT} field-sizing-content min-h-24 resize-y`}
              />
            </Field>
          ))}
          <Field label="Tech, with commas" htmlFor={`${id}tech`}>
            <input id={`${id}tech`} value={values.tech} onChange={set('tech')} className={INPUT} />
          </Field>
          <Field label="Skills, with commas" htmlFor={`${id}skills`}>
            <input id={`${id}skills`} value={values.skills} onChange={set('skills')} className={INPUT} />
          </Field>
        </div>
      </PanelBody>
      <PanelActions>
        <Button type="submit" variant="default" disabled={isTitleEmpty || edit.isPending}>
          {edit.isPending ? 'Saving' : 'Save'}
        </Button>
        <Button onClick={() => (isChanged ? setIsAsking(true) : onDone())}>Cancel</Button>
      </PanelActions>

      <AlertDialog
        open={isAsking || blocker.state === 'blocked'}
        onOpenChange={(isOpen) => !isOpen && keepEditing()}
      >
        <AlertDialogContent>
          <AlertDialogTitle>Leave without saving?</AlertDialogTitle>
          <AlertDialogDescription>Your changes to this entry will be lost.</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel asChild>
              <Button variant="default">Keep editing</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button onClick={discard}>Discard changes</Button>
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

const INPUT =
  'w-full min-h-11 rounded-[10px] border bg-background px-3 py-2.5 text-foreground aria-invalid:border-destructive phone:bg-card';

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-[15px] font-semibold text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
