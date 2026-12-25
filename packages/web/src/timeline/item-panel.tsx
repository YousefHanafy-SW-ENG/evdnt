import type { ItemPatch, WorkItem } from '@evdnt/server/types';
import { ArrowLeft, Check, Copy, Eye, EyeOff, Pencil, Star } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ProjectDot } from '@/components/project-dot';
import { Button } from '@/components/ui/button';
import { copyText } from '@/lib/clipboard';
import { useEditItem } from '@/lib/queries';
import { ItemForm } from './item-form';
import { itemMeta } from './item-meta';
import { PanelActions, PanelBody } from './panel-layout';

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

  const copyBullet = () => {
    copyText(item.resumeBullet).then(
      () => toast.success('Bullet copied'),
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
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <ProjectDot project={item.project} />
          {itemMeta(item)}
        </p>
        <Button
          aria-pressed={item.star}
          onClick={() => save({ star: !item.star })}
          className={item.star ? 'text-star' : 'text-muted-foreground'}
        >
          <Star aria-hidden />
          {item.star ? 'Star story' : 'Add star'}
        </Button>
      </div>
    </>
  );

  if (isEditing) return <ItemForm item={item} top={top} onDone={() => setIsEditing(false)} />;

  return (
    <>
      <PanelBody>
        {top}
        {item.hidden && (
          <p className="mt-3 rounded-xl bg-muted px-[18px] py-3 text-[15px]">This entry is hidden from every list.</p>
        )}
        <h2 className="mt-3 mb-[22px] text-[26px] leading-[1.2] font-semibold tracking-[-.015em] break-words">
          {item.title}
        </h2>
        {item.fromCommits && (
          <p className="mb-[22px] rounded-xl bg-muted px-[18px] py-3 text-[15px]">
            Written from your git commits, because there are no sessions left from this time. Commits do not show why you
            did it, so press Edit to add what you remember.
          </p>
        )}
        <Part name="Problem" text={item.problem} />
        <Part name="What I did" text={item.whatIDid} />
        <Part name="Result" text={item.result} />
        <Part name="Resume bullet" text={item.resumeBullet} />
        {item.interviewQuestion && (
          <div className="mt-1 mb-[22px] rounded-xl bg-muted px-[18px] py-4">
            <h3 className="text-sm font-semibold text-star">Good answer for</h3>
            <p className="mt-0.5 text-lg font-medium break-words">{item.interviewQuestion}</p>
          </div>
        )}
        <Part name="Interview story" text={item.interviewStory} />
        <Part name="Tech" text={item.tech.join(', ')} />
        <Part name="Skills" text={item.skills.join(', ')} />
        <div className="flex flex-wrap gap-2 phone:*:flex-1">
          <Button
            aria-pressed={item.usedInInterview}
            onClick={() => save({ usedInInterview: !item.usedInInterview })}
            className={item.usedInInterview ? 'text-primary' : ''}
          >
            <Check aria-hidden />
            {item.usedInInterview ? 'Used in interview' : 'Mark as used'}
          </Button>
          {item.hidden ? (
            <Button onClick={() => save({ hidden: false }, () => toast.success('Entry is back'))}>
              <Eye aria-hidden />
              Show again
            </Button>
          ) : (
            <Button onClick={hide}>
              <EyeOff aria-hidden />
              Hide
            </Button>
          )}
        </div>
      </PanelBody>
      <PanelActions>
        <Button variant="default" onClick={copyBullet} disabled={!item.resumeBullet}>
          <Copy aria-hidden />
          Copy bullet
        </Button>
        <Button onClick={startEdit}>
          <Pencil aria-hidden />
          Edit
        </Button>
      </PanelActions>
    </>
  );
}

function Part({ name, text }: { name: string; text: string }) {
  if (!text) return null;
  return (
    <section className="mb-[18px]">
      <h3 className="mb-1 text-[15px] font-semibold text-muted-foreground">{name}</h3>
      <p className="break-words whitespace-pre-line">{text}</p>
    </section>
  );
}
