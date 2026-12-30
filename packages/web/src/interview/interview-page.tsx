import type { WorkItem } from '@evdnt/server/types';
import { useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { PageHeader, SCREEN_BODY, ScreenBody } from '@/components/page-header';
import { SelectField } from '@/components/select-field';
import { EmptyState, ErrorState, Skeleton, StaleNote } from '@/components/states';
import { Button } from '@/components/ui/button';
import { useItems } from '@/lib/queries';
import { usePageTitle } from '@/lib/use-page-title';
import { useIsPhone } from '@/lib/use-phone';
import { cn } from '@/lib/utils';
import { QuestionCard, questionOf } from './question-card';

/** The skill and the open question are in the address: `/interview?skill=…&question=…`. */
export function InterviewPage() {
  usePageTitle('Interview prep');
  const stories = useItems({ star: true });
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const skill = params.get('skill') ?? undefined;
  const skills = skillsOf(stories.data?.items ?? []);
  return (
    <>
      <PageHeader title="Interview prep">
        {skills.length > 0 && (
          <SelectField
            label="Skill"
            value={(skill && skills.find((name) => sameName(name, skill))) ?? skill ?? ''}
            onChange={(value) => void navigate(urlWith({ skill: value || undefined }), { preventScrollReset: true })}
            options={[{ value: '', name: 'All skills' }, ...skills.map((name) => ({ value: name, name }))]}
          />
        )}
      </PageHeader>
      {stories.data && <StaleNote error={stories.error} />}
      {stories.isPending ? (
        <div role="status" aria-label="Loading your stories" className={cn('flex gap-8', SCREEN_BODY)}>
          <div className="flex flex-[1_1_320px] flex-col gap-3 phone:hidden">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
          <Skeleton className="h-130 flex-[2_1_520px] rounded-xl" />
        </div>
      ) : !stories.data ? (
        <ScreenBody>
          <ErrorState title="Your stories could not be loaded" error={stories.error!} onRetry={() => void stories.refetch()} />
        </ScreenBody>
      ) : stories.data.items.length === 0 ? (
        <ScreenBody>
          <EmptyState title="No star stories yet">
            <p className="mb-5">
              Open an entry on the Timeline that you would like to talk about, and press “Add star”. Its interview
              question then shows up here.
            </p>
            <Button asChild variant="default">
              <Link to="/">Go to the Timeline</Link>
            </Button>
          </EmptyState>
        </ScreenBody>
      ) : (
        <Practice stories={stories.data.items} skill={skill} />
      )}
    </>
  );
}

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every skill once, whatever its spelling, in alphabetical order. */
const skillsOf = (stories: WorkItem[]) =>
  stories
    .flatMap((story) => story.skills)
    .filter((name, i, all) => all.findIndex((other) => sameName(other, name)) === i)
    .sort((a, b) => a.localeCompare(b));

const urlWith = (changes: { skill?: string; question?: string }) => {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(changes)) if (value) query.set(name, value);
  return `/interview${query.size > 0 ? `?${query}` : ''}`;
};

function Practice({ stories, skill }: { stories: WorkItem[]; skill: string | undefined }) {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const isPhone = useIsPhone();
  const card = useRef<HTMLElement>(null);

  const wanted = params.get('question') ?? undefined;
  const list = skill ? stories.filter((s) => s.skills.some((name) => sameName(name, skill))) : stories;
  const position = Math.max(0, list.findIndex((story) => story.id === wanted));
  const open = list[position];

  const next = list[(position + 1) % list.length];
  const goToNext = () => {
    void navigate(urlWith({ skill, question: next?.id }), { preventScrollReset: true });
    card.current?.scrollIntoView({ block: 'nearest' });
  };

  if (!open) {
    return (
      <ScreenBody>
        <EmptyState title={`No star story with the skill “${skill}”`}>
          <Button asChild className="mt-4">
            <Link to="/interview">Show all skills</Link>
          </Button>
        </EmptyState>
      </ScreenBody>
    );
  }

  const questions = (
    <ul className="flex min-w-0 flex-[1_1_320px] flex-col gap-0.5 desktop:px-4 desktop:pt-1 desktop:pb-8 phone:-mx-3">
      {list.map((story) => (
        <li key={story.id}>
          <Link
            to={urlWith({ skill, question: story.id })}
            preventScrollReset
            // On phones the list is under the question.
            onClick={() => card.current?.scrollIntoView({ block: 'nearest' })}
            aria-current={story === open ? 'true' : undefined}
            className="flex items-center gap-3 rounded-[10px] p-3 transition-colors duration-100 hover:bg-secondary aria-[current]:bg-secondary"
          >
            <span className="min-w-0 flex-1 break-words">
              <span className="block font-medium">{questionOf(story)}</span>
              <span className="block text-sm text-muted-foreground">{story.title}</span>
            </span>
            {story.usedInInterview && (
              <span className="flex-none text-[13px] text-muted-foreground">
                Used<span className="sr-only"> in an interview</span>
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <>
      {wanted && open.id !== wanted && (
        <p role="status" className="mb-4 text-muted-foreground desktop:px-7">
          The question from this link is not in the list any more. This is the first one.
        </p>
      )}
      <div className="flex flex-wrap items-stretch desktop:min-h-[calc(100dvh-80px)] phone:flex-col phone:gap-6">
        {!isPhone && questions}
        <article
          ref={card}
          aria-label="Question"
          className="flex min-w-0 flex-[2_1_520px] scroll-my-24 flex-col desktop:border-l desktop:px-14 desktop:pt-6 desktop:pb-10 phone:flex-none"
        >
          <QuestionCard key={open.id} story={open} hasNext={list.length > 1} onNext={goToNext} />
        </article>
        {isPhone && questions}
      </div>
    </>
  );
}
