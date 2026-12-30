import type { ItemPatch, WorkItem } from '@evdnt/server/types';
import { ArrowLeft, Check, Eye, EyeOff, Pencil, Star } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { toast } from 'sonner';
import { SelectField } from '@/components/select-field';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { useEditItem, useProjects } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { ItemForm } from './item-form';
import { writtenLine } from './item-meta';
import { PanelBody } from './panel-layout';

interface ItemPanelProps {
  item: WorkItem;
  /** Only on phones, where the entry covers the list. */
  back?: { name: string; go: () => void };
  onStartEdit: () => void;
  onHidden: () => void;
}

/** One entry: to read, or to edit after pressing Edit. */
export function ItemPanel({ item, back, onStartEdit, onHidden }: ItemPanelProps) {
  const [isEditing, setIsEditing] = useState(false);
  const edit = useEditItem();

  /** For the toggles, which are saved at once. */
  const save = (patch: ItemPatch, onDone?: () => void) => {
    edit.mutate(
      { id: item.id, patch },
      {
        onSuccess: onDone,
        onError: (error) => toast.error(`Not saved. ${error.message}`),
      },
    );
  };

  const hide = () => {
    // `mutateAsync`, because this panel is gone before the answer comes.
    edit
      .mutateAsync({ id: item.id, patch: { hidden: true } })
      .then(() =>
        toast.success('Entry hidden', {
          duration: 8000,
          action: {
            label: 'Undo',
            onClick: () => {
              edit
                .mutateAsync({ id: item.id, patch: { hidden: false } })
                .then(() => toast.success('Entry is back'))
                .catch((error: Error) => toast.error(`Still hidden. ${error.message}`));
            },
          },
        }),
      )
      .catch((error: Error) => toast.error(`Not hidden. ${error.message}`));
    onHidden();
  };

  const [isCopied, setIsCopied] = useState(false);
  const copyBullet = () => {
    copyText(item.resumeBullet).then(
      () => {
        setIsCopied(true);
        toast.success('Bullet copied');
      },
      () => toast.error('The browser did not allow copying.'),
    );
  };

  const startEdit = () => {
    onStartEdit();
    setIsEditing(true);
  };

  const top = (
    <>
      {back && (
        <Button variant="ghost" className="-ml-3 mb-1.5 px-3" onClick={back.go}>
          <ArrowLeft aria-hidden />
          {back.name}
        </Button>
      )}
      <div className="-mx-3 flex flex-wrap items-center justify-between gap-2">
        <MoveProject item={item} onMove={(projectId) => save({ projectId }, () => toast.success('Entry moved'))} />
        <div className="flex gap-0.5">
          <IconButton
            label="Star story"
            isPressed={item.star}
            onClick={() => save({ star: !item.star })}
          >
            <Star className={item.star ? 'fill-star-fill text-star-fill' : ''} aria-hidden />
          </IconButton>
          {item.hidden ? (
            <IconButton label="Show again" onClick={() => save({ hidden: false }, () => toast.success('Entry is back'))}>
              <Eye aria-hidden />
            </IconButton>
          ) : (
            <IconButton label="Hide" onClick={hide}>
              <EyeOff aria-hidden />
            </IconButton>
          )}
          {!isEditing && (
            <IconButton label="Edit" onClick={startEdit}>
              <Pencil aria-hidden />
            </IconButton>
          )}
        </div>
      </div>
    </>
  );

  if (isEditing) return <ItemForm item={item} top={top} onDone={() => setIsEditing(false)} />;

  return (
    <PanelBody>
      <div className="flex flex-col gap-6">
        <div>{top}</div>
        {item.hidden && <Note>This entry is hidden from every list.</Note>}
        <div>
          <h2 className="text-[32px] leading-[1.12] font-semibold tracking-[-0.025em] text-balance break-words phone:text-[26px]">
            {item.title}
          </h2>
          <p className="mt-2.5 text-sm text-muted-foreground">{writtenLine(item)}</p>
        </div>
        {item.fromCommits && (
          <Note>
            Written from your git commits, because there are no sessions left from this time. Commits do not show why you
            did it, so press Edit to add what you remember.
          </Note>
        )}
        {item.resumeBullet && (
          <section className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-xl bg-secondary py-4 pr-4 pl-5">
            <div className="min-w-0 flex-[1_1_260px]">
              <h3 className="mb-1 text-[13px] font-medium text-muted-foreground">Resume bullet</h3>
              <p className="text-base font-medium break-words">{item.resumeBullet}</p>
            </div>
            <Button variant="default" onClick={copyBullet} className="min-w-[84px] rounded-[9px]">
              {isCopied ? 'Copied' : 'Copy'}
            </Button>
          </section>
        )}
        <Part name="Problem" text={item.problem} />
        <Part name="What I did" text={item.whatIDid} />
        <Part name="Result" text={item.result} />
        {(item.interviewQuestion || item.interviewStory) && (
          <section>
            <h3 className="mb-1 text-[13px] font-medium text-star">Good answer for</h3>
            {item.interviewQuestion && <p className="mb-1.5 text-lg font-medium break-words">{item.interviewQuestion}</p>}
            {item.interviewStory && <Text>{item.interviewStory}</Text>}
            <Button
              variant="ghost"
              aria-pressed={item.usedInInterview}
              onClick={() => save({ usedInInterview: !item.usedInInterview })}
              className={cn('mt-2 -ml-3 px-3', item.usedInInterview ? 'text-primary' : 'text-muted-foreground')}
            >
              <Check aria-hidden />
              {item.usedInInterview ? 'Used in interview' : 'Mark as used'}
            </Button>
          </section>
        )}
        <Part name="Skills" text={item.skills.join(', ')} />
      </div>
    </PanelBody>
  );
}

/** The project of the entry, as a list to move it to another project. */
function MoveProject({ item, onMove }: { item: WorkItem; onMove: (projectId: string) => void }) {
  const { data } = useProjects();
  const others = (data?.projects ?? []).filter((project) => project.id !== item.project.id && !project.hidden);
  if (others.length === 0) return <span className="px-3 font-medium text-muted-foreground">{item.project.name}</span>;
  return (
    <SelectField
      label="Project of this entry"
      isQuiet
      value={item.project.id}
      onChange={onMove}
      options={[item.project, ...others].map((project) => ({ value: project.id, name: project.name }))}
    />
  );
}

function IconButton({
  label,
  isPressed,
  onClick,
  children,
}: {
  label: string;
  isPressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={isPressed}
      onClick={onClick}
      className="grid size-10 place-items-center rounded-[9px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground [&_svg]:size-[18px] [&_svg]:stroke-[1.7]"
    >
      {children}
    </button>
  );
}

const Note = ({ children }: { children: ReactNode }) => (
  <p className="rounded-xl bg-secondary px-[18px] py-3 text-[15px]">{children}</p>
);

const Text = ({ children }: { children: string }) => (
  <p className="max-w-[62ch] text-base leading-[1.6] break-words whitespace-pre-line">{children}</p>
);

function Part({ name, text }: { name: string; text: string }) {
  if (!text) return null;
  return (
    <section>
      <h3 className="mb-1 text-[13px] font-medium text-muted-foreground">{name}</h3>
      <Text>{text}</Text>
    </section>
  );
}
