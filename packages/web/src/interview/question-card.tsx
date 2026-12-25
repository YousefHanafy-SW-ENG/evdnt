import type { WorkItem } from '@evdnt/server/types';
import { ArrowRight, Check, Eye } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { longDay } from '@/lib/dates';
import { useEditItem } from '@/lib/queries';

/** A starred entry can be without a question, for example when the AI had not written one. */
export const questionOf = (story: WorkItem) => story.interviewQuestion || `Tell me about this work: ${story.title}`;

interface QuestionCardProps {
  story: WorkItem;
  /** From 1. */
  position: number;
  total: number;
  isShown: boolean;
  onToggle: () => void;
  onNext: () => void;
}

export function QuestionCard({ story, position, total, isShown, onToggle, onNext }: QuestionCardProps) {
  const edit = useEditItem();
  const id = useId();
  const toggleUsed = () =>
    edit.mutate(
      { id: story.id, patch: { usedInInterview: !story.usedInInterview } },
      { onError: (error) => toast.error(`Not saved. ${error.message}`) },
    );

  return (
    <article className="flex min-h-130 flex-col rounded-2xl border bg-card px-9 pt-8 pb-9 shadow-panel phone:min-h-[470px] phone:px-5 phone:py-[22px]">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm whitespace-nowrap text-muted-foreground">
          Question {position} of {total}
        </p>
        <span aria-hidden className="h-1.5 flex-[0_1_200px] rounded-[3px] bg-muted">
          <span
            className="block h-1.5 rounded-[3px] bg-primary transition-[width] duration-250"
            style={{ width: `${(position / total) * 100}%` }}
          />
        </span>
      </div>
      {/* Read aloud when Next question changes it. */}
      <h2
        aria-live="polite"
        className="mt-7 max-w-[20ch] text-[40px] leading-[1.12] font-semibold tracking-[-.025em] break-words phone:text-[29px]"
      >
        {questionOf(story)}
      </h2>
      <div id={`${id}story`} className="mt-[26px]">
        {isShown ? (
          <div className="animate-in-up">
            <p className="mb-1.5 font-semibold break-words text-star">{story.title}</p>
            <Story story={story} />
            <p className="mt-3.5 text-sm text-muted-foreground">
              {story.project.name}, {longDay(story.lastDate)}. {sentence(story.skills)}
            </p>
          </div>
        ) : (
          <p className="text-lg text-muted-foreground">Say your answer first. Aim for about a minute.</p>
        )}
      </div>
      <div className="mt-auto flex flex-wrap gap-2 pt-8 phone:*:flex-[1_1_40%]">
        <Button
          variant="default"
          aria-expanded={isShown}
          aria-controls={`${id}story`}
          onClick={onToggle}
          className="phone:min-h-[50px] phone:basis-full"
        >
          <Eye aria-hidden />
          {isShown ? 'Hide story' : 'Show story'}
        </Button>
        <Button onClick={onNext} disabled={total < 2}>
          Next question
          <ArrowRight aria-hidden />
        </Button>
        <Button
          aria-pressed={story.usedInInterview}
          onClick={toggleUsed}
          className={story.usedInInterview ? 'text-primary' : ''}
        >
          <Check aria-hidden />
          {story.usedInInterview ? 'Used in interview' : 'Mark as used'}
        </Button>
      </div>
    </article>
  );
}

function Story({ story }: { story: WorkItem }) {
  if (story.interviewStory) {
    return <p className="max-w-[60ch] text-lg leading-[1.65] break-words whitespace-pre-line">{story.interviewStory}</p>;
  }
  return (
    <p className="max-w-[60ch] text-lg leading-[1.65]">
      This entry has no interview story yet.{' '}
      <Link
        to={`/?month=${story.lastDate.slice(0, 7)}&item=${story.id}`}
        className="text-primary underline underline-offset-3 hover:text-foreground"
      >
        Open it to write one
      </Link>
    </p>
  );
}

/** `Problem solving, architecture` */
const sentence = (names: string[]) => names.map((name, i) => (i === 0 ? name : lowerFirst(name))).join(', ');
/** Leaves names such as `API design` alone. */
const lowerFirst = (name: string) => (/^[A-Z][a-z]/.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);
