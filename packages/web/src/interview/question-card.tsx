import type { WorkItem } from '@evdnt/server/types';
import { ChevronRight } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { longDay } from '@/lib/dates';
import { useEditItem } from '@/lib/queries';
import { cn } from '@/lib/utils';

/** A starred entry can be without a question, for example when the AI had not written one. */
export const questionOf = (story: WorkItem) => story.interviewQuestion || `Tell me about this work: ${story.title}`;

/** One minute, shown as 20 blocks of three seconds. */
const SECONDS = 60;
const BLOCKS = 20;

interface QuestionCardProps {
  story: WorkItem;
  /** Whether there is another question to go to. */
  hasNext: boolean;
  onNext: () => void;
}

/**
 * One question, with a minute to answer it out loud. The story stays hidden until it is asked for,
 * or until the minute is stopped or over. A new question starts again, because the card gets a new key.
 */
export function QuestionCard({ story, hasNext, onNext }: QuestionCardProps) {
  const edit = useEditItem();
  const id = useId();
  const [left, setLeft] = useState(SECONDS);
  const [isRunning, setIsRunning] = useState(false);
  const [isShown, setIsShown] = useState(false);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setLeft((seconds) => Math.max(0, seconds - 1)), 1000);
    return () => clearInterval(timer);
  }, [isRunning]);
  useEffect(() => {
    if (left === 0) setIsRunning(false);
  }, [left]);

  const start = () => {
    setLeft(SECONDS);
    setIsShown(false);
    setIsRunning(true);
  };
  const show = () => {
    setIsRunning(false);
    setIsShown(true);
  };
  const toggleUsed = () =>
    edit.mutate(
      { id: story.id, patch: { usedInInterview: !story.usedInInterview } },
      { onError: (error) => toast.error(`Not saved. ${error.message}`) },
    );

  const isOver = left === 0;
  const main = isShown
    ? { label: 'Try again', run: start }
    : isRunning
      ? { label: 'Stop and check', run: show }
      : isOver
        ? { label: 'Check my story', run: show }
        : { label: 'Start the minute', run: start };
  const lit = Math.ceil(left / (SECONDS / BLOCKS));
  const timeText = isRunning
    ? `${left} seconds left`
    : isOver
      ? 'Time is up. Now check your story.'
      : 'Say your answer out loud. You have a minute.';

  return (
    <div className="flex min-h-full flex-col gap-7 phone:min-h-[470px]">
      <div className="flex flex-1 flex-col justify-center gap-7">
        {/* Read aloud when Next question changes it. */}
        <h2
          aria-live="polite"
          className="text-[clamp(34px,4.4vw,56px)] leading-[1.05] font-semibold tracking-[-0.035em] text-balance break-words phone:text-[29px]"
        >
          {questionOf(story)}
        </h2>
        <div id={`${id}story`}>
          {isShown ? (
            <div className="animate-in-up">
              <p className="mb-2 font-semibold break-words text-star">{story.title}</p>
              <Story story={story} />
              <p className="mt-3.5 text-sm text-muted-foreground">
                {story.project.name}, {longDay(story.lastDate)}. {sentence(story.skills)}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3.5">
              <div
                role="progressbar"
                aria-label="Time left"
                aria-valuemin={0}
                aria-valuemax={SECONDS}
                aria-valuenow={left}
                aria-valuetext={`${left} seconds left`}
                className="flex gap-1"
              >
                {Array.from({ length: BLOCKS }, (_, i) => (
                  <span
                    key={i}
                    className={cn(
                      'h-[22px] max-w-[22px] flex-1 rounded-md transition-colors duration-300',
                      i < lit ? 'bg-primary' : 'bg-secondary',
                    )}
                  />
                ))}
              </div>
              <p aria-live={isOver ? 'polite' : 'off'} className="text-[17px] text-muted-foreground">
                {timeText}
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 phone:*:flex-[1_1_40%]">
        <Button variant="default" onClick={main.run} className="min-h-12 px-5 phone:basis-full">
          {main.label}
        </Button>
        {!isShown && (
          <Button aria-expanded={false} aria-controls={`${id}story`} onClick={show} className="min-h-12">
            Show story
          </Button>
        )}
        <Button aria-pressed={story.usedInInterview} onClick={toggleUsed} className="min-h-12">
          {story.usedInInterview ? 'Used in an interview' : 'Mark as used'}
        </Button>
        <Button onClick={onNext} disabled={!hasNext} className="min-h-12 desktop:ml-auto">
          Next question
          <ChevronRight aria-hidden />
        </Button>
      </div>
    </div>
  );
}

function Story({ story }: { story: WorkItem }) {
  if (story.interviewStory) {
    return <p className="max-w-[58ch] text-[19px] leading-[1.6] break-words whitespace-pre-line">{story.interviewStory}</p>;
  }
  return (
    <p className="max-w-[58ch] text-[19px] leading-[1.6]">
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
