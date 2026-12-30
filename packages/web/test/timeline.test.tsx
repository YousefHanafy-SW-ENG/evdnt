// @vitest-environment jsdom
import type { DaysReply, ItemPatch, StatusReply, WorkItem } from '@evdnt/server/types';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LazyMotion, domAnimation } from 'motion/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { Toaster } from '../src/components/ui/sonner';
import { createQueryClient } from '../src/lib/queries';
import { routes } from '../src/routes';

const shop = { id: 'p1', name: 'shop', color: 0 };
const newItem = (id: string, title: string): WorkItem => ({
  id,
  project: shop,
  title,
  type: 'Bug fix',
  problem: `Problem of ${title}`,
  whatIDid: '',
  result: '',
  interviewStory: '',
  interviewQuestion: '',
  resumeBullet: '',
  tech: ['React', 'CSS'],
  skills: [],
  star: false,
  usedInInterview: false,
  hidden: false,
  fromCommits: false,
  tool: null,
  editedFields: [],
  firstDate: '2026-12-02',
  lastDate: '2026-12-02',
  updatedAt: '2026-12-02T10:00:00.000Z',
});

let items: WorkItem[];
let patches: ItemPatch[];
let failure: string | undefined;
let months: DaysReply['months'];
let status: StatusReply;

/** A server with one day in December 2026. */
async function answer(path: string, init?: RequestInit): Promise<Response> {
  const url = new URL(path, 'http://localhost');
  if (failure) return Response.json({ error: { code: 'internal', message: failure } }, { status: 500 });
  if (init?.method === 'PATCH') {
    const patch = JSON.parse(String(init.body)) as ItemPatch;
    patches.push(patch);
    items = items.map((item) => (url.pathname.endsWith(item.id) ? { ...item, ...patch } : item));
    return Response.json(items.find((item) => url.pathname.endsWith(item.id)));
  }
  if (url.pathname === '/api/status') return Response.json(status);
  if (url.pathname === '/api/projects') {
    const project = { client: null, repoKey: 'x', hidden: false, totals: { items: 0, activeDays: 0 }, months: [], latest: null };
    const off = url.searchParams.get('hidden') === 'true';
    const projects = [{ ...shop, ...project }, { id: 'p2', name: 'blog', color: 1, ...project }, { id: 'p3', name: 'secret', color: 2, ...project, hidden: true }];
    return Response.json({ month: '2026-12', projects: projects.filter((p) => p.hidden === off) });
  }
  const listed = items.filter((item) => !item.hidden);
  const totals = { items: listed.length, activeDays: 1 };
  const ofDay = listed.filter((item) => !item.fromCommits);
  const day = { project: shop, summary: 'A good day.', commits: 1, unfinished: null };
  const reply: DaysReply =
    items.length === 0
      ? { month: null, totals: { items: 0, activeDays: 0 }, strip: [], days: [], fromCommits: [], months: [], projects: [], numbers: null }
      : {
          month: url.searchParams.get('month') ?? '2026-12',
          totals,
          strip: [{ date: '2026-12-02', items: listed.length, stars: 0, projects: listed.map(() => shop.id) }],
          days: ofDay.length > 0 ? [{ date: '2026-12-02', projects: [day], items: ofDay }] : [],
          fromCommits: listed.filter((item) => item.fromCommits),
          months: [{ month: '2026-12', ...totals }, ...months],
          projects: [shop],
          numbers: { lastMonth: { month: '2026-11', items: 1, projects: [{ id: 'p1', items: 1 }] }, streak: 1, newTech: [] },
        };
  return Response.json(reply);
}

function open(address = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <LazyMotion features={domAnimation}>
        <RouterProvider router={router} />
        <Toaster />
      </LazyMotion>
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}
const entry = () => within(screen.getByRole('article', { name: 'Open entry' }));

beforeEach(() => {
  items = [newItem('a', 'Cart'), newItem('b', 'Login')];
  patches = [];
  failure = undefined;
  months = [{ month: '2026-10', items: 1, activeDays: 1 }, { month: '2025-12', items: 4, activeDays: 2 }];
  status = { lastRunAt: null, unfinishedDays: 0, isAddingOlder: false, revision: '1', tools: [] };
  vi.stubGlobal('fetch', vi.fn(answer));
  const list = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal('matchMedia', () => list);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('scrollTo', () => {});
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('shows the month, and the newest entry beside the list', async () => {
  open();
  expect(screen.getByRole('status', { name: 'Loading your work' })).toBeTruthy();
  const numbers = within(await screen.findByRole('region', { name: 'This month in numbers' }));
  expect(numbers.getByText(/pieces of work in December/).textContent).toMatch(/^2 pieces/);
  expect(screen.getByRole('heading', { name: 'Wednesday 2 December' })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^All work\s*2\s*1 more than November/, pressed: true })).toBeTruthy();
  expect(screen.getByRole('button', { name: /^shop\s*2\s*1 more than November/, pressed: false })).toBeTruthy();
  expect(entry().getByRole('heading', { name: 'Cart' })).toBeTruthy();
  // The step skips November, because it has no work.
  expect(screen.getByRole('link', { name: /Previous month, October/ })).toBeTruthy();
  expect(screen.queryByRole('link', { name: /Next month/ })).toBeNull();
});

test('the month heading lists every month with work, by year', async () => {
  const { router, user } = open('/?project=p1');
  await user.click(await screen.findByRole('button', { name: 'December' }));
  expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label')).filter(Boolean)).toEqual(['2026', '2025']);
  expect(screen.getAllByRole('menuitemradio').map((option) => option.textContent)).toEqual([
    'December 2 entries', 'October 1 entry', 'December 4 entries',
  ]);
  expect(screen.getByRole('menuitemradio', { checked: true }).textContent).toBe('December 2 entries');
  await user.click(screen.getByRole('menuitemradio', { name: 'October 1 entry' }));
  // The project filter stays.
  await waitFor(() => expect(router.state.location.search).toBe('?month=2026-10&project=p1'));
});

test('the end of a month leads to the one before it', async () => {
  const { router, user } = open();
  await user.click(await screen.findByRole('link', { name: 'Go to October 1 entry' }));
  expect(router.state.location.search).toBe('?month=2026-10');
  await screen.findByRole('link', { name: 'Go to December 2025 4 entries' });
  expect(document.activeElement?.id).toBe('content');
});

test('a log of one month has no way to other months', async () => {
  months = [];
  open();
  await screen.findByRole('heading', { name: 'December' });
  for (const name of [/(Previous|Next) month/, 'December']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByRole('link', { name: /Go to/ })).toBeNull();
});

test('entries from commits come after the days', async () => {
  items = [{ ...newItem('c', 'Old cart'), fromCommits: true }, newItem('a', 'Cart')];
  open();
  await screen.findByRole('heading', { name: 'Earlier in December, from commits' });
  const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
  expect(headings.slice(0, 2)).toEqual(['Wednesday 2 December', 'Earlier in December, from commits']);
  const rows = screen.getAllByRole('link').filter((link) => link.id.startsWith('entry-'));
  expect(rows.map((row) => row.id)).toEqual(['entry-a', 'entry-c']);
});

test('each entry names its tool, and all tools are listed together', async () => {
  items = [{ ...newItem('a', 'Cart'), tool: 'claude_code' }, { ...newItem('b', 'Login'), tool: 'codex' }];
  open();
  expect(await screen.findByRole('link', { name: /Login.*shop, bug fix, Codex CLI/ })).toBeTruthy();
  expect(screen.getByRole('link', { name: /Cart.*shop, bug fix, Claude Code/ })).toBeTruthy();
  expect(entry().getByText(/Written by Claude Code on 2 December\.$/)).toBeTruthy();
  const rows = screen.getAllByRole('link').filter((link) => link.id.startsWith('entry-'));
  expect(rows.map((row) => row.id)).toEqual(['entry-a', 'entry-b']);
  expect(screen.queryByRole('navigation', { name: 'Filter by tool' })).toBeNull();
});

test('Stars shows only the entries with a star, and the address keeps it', async () => {
  items = [{ ...newItem('a', 'Cart'), star: true }, newItem('b', 'Login')];
  const { user, router } = open();
  await user.click(await screen.findByRole('button', { name: 'Stars', pressed: false }));
  const rows = () => screen.getAllByRole('link').filter((link) => link.id.startsWith('entry-')).map((row) => row.id);
  await waitFor(() => expect(rows()).toEqual(['entry-a']));
  expect(router.state.location.search).toContain('stars=1');
  expect(screen.getByRole('button', { name: 'Only stars', pressed: true })).toBeTruthy();
});

test('an entry moves to another project from its project list', async () => {
  const { user } = open();
  const list = await screen.findByRole('combobox', { name: 'Project of this entry' });
  await waitFor(() => expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['shop', 'blog']));
  await user.selectOptions(list, 'blog');
  await screen.findByText('Entry moved');
  expect(patches).toEqual([{ projectId: 'p2' }]);
});

test('older months appear by themselves while evdnt adds them', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  status = { ...status, isAddingOlder: true };
  open();
  await screen.findByText('Adding older months');
  await screen.findByRole('link', { name: 'Go to October 1 entry' });
  months = [{ month: '2026-11', items: 3, activeDays: 1 }, ...months];
  status = { ...status, revision: '2' };
  await vi.advanceTimersByTimeAsync(5000);
  await screen.findByRole('link', { name: 'Go to November 3 entries' });
  status = { ...status, isAddingOlder: false };
  await vi.advanceTimersByTimeAsync(5000);
  await waitFor(() => expect(screen.queryByText('Adding older months')).toBeNull());
  const calls = vi.mocked(fetch).mock.calls.length;
  await vi.advanceTimersByTimeAsync(20_000);
  expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
});

test('the open entry is in the address', async () => {
  const { router, user } = open();
  await user.click(await screen.findByRole('link', { name: /Login/ }));
  expect(router.state.location.search).toBe('?month=2026-12&item=b');
  await entry().findByRole('heading', { name: 'Login' });
  await router.navigate(-1);
  await entry().findByRole('heading', { name: 'Cart' });
});

test('Save sends only the fields that changed', async () => {
  const { user } = open('/?item=b');
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  const title = screen.getByLabelText('Title');
  await user.clear(title);
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  await user.type(title, ' Sign-in ');
  await user.type(screen.getByLabelText('Tech, with commas'), ', Vue,, Vue');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await entry().findByRole('heading', { name: 'Sign-in' });
  expect(patches).toEqual([{ title: 'Sign-in', tech: ['React', 'CSS', 'Vue'] }]);
});

test('warns before changes are lost', async () => {
  const { router, user } = open('/?item=b');
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  await user.type(screen.getByLabelText('Result'), 'Better');
  void router.navigate('/stats');
  await user.click(await screen.findByRole('button', { name: 'Keep editing' }));
  expect(screen.getByLabelText('Result')).toHaveProperty('value', 'Better');
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
  await user.click(await screen.findByRole('button', { name: 'Discard changes' }));
  await waitFor(() => expect(screen.queryByLabelText('Result')).toBeNull());
  expect(patches).toEqual([]);
});

test('says when an entry comes from commits only', async () => {
  const [first, ...rest] = items;
  items = [{ ...first!, fromCommits: true }, ...rest];
  open('/?item=a');
  await screen.findByText(/^Written from your git commits/);
  expect(entry().getByText(/Written from commits on 2 December\.$/)).toBeTruthy();
});

test('Hide removes the entry, and Undo brings it back', async () => {
  const { user } = open();
  await user.click(await screen.findByRole('button', { name: 'Hide' }));
  await waitFor(() => expect(screen.queryByRole('link', { name: /Cart/ })).toBeNull());
  await user.click(await screen.findByRole('button', { name: 'Undo' }));
  await screen.findByRole('link', { name: /Cart/ });
  expect(patches).toEqual([{ hidden: true }, { hidden: false }]);
});

test('a toggle that cannot be saved goes back', async () => {
  const { user } = open();
  const star = await screen.findByRole('button', { name: 'Star story', pressed: false });
  failure = 'The disk is full.';
  await user.click(star);
  await screen.findByText('Not saved. The disk is full.');
  expect(screen.getByRole('button', { name: 'Star story', pressed: false })).toBeTruthy();
});

test('has an empty state, and an error state that can try again', async () => {
  items = [];
  failure = 'The disk is full.';
  const { user } = open();
  await screen.findByText('The disk is full.');
  failure = undefined;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await screen.findByText('Nothing logged yet');
});

test('the keys 1 to 5 pick a project, unless someone is typing, and the pick stays in the address', async () => {
  const { router, user } = open();
  await screen.findByRole('button', { name: /^shop/ });
  await user.keyboard('2');
  await waitFor(() => expect(router.state.location.search).toBe('?month=2026-12&project=p1'));
  expect(screen.getByRole('button', { name: /^shop/, pressed: true })).toBeTruthy();
  await user.keyboard('1');
  await waitFor(() => expect(router.state.location.search).toBe('?month=2026-12'));
  await user.click(screen.getByRole('button', { name: 'Search' }));
  await user.keyboard('2');
  expect(router.state.location.search).toBe('?month=2026-12');
});

test('picking a day shows only that day, until every day is asked for again', async () => {
  const { user } = open();
  await user.click(await screen.findByRole('button', { name: 'Wednesday 2 December: 2 entries' }));
  expect(screen.getByRole('button', { name: 'Wednesday 2 December: 2 entries', pressed: true })).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Show every day' }));
  expect(screen.queryByRole('button', { name: 'Show every day' })).toBeNull();
  // Days without work cannot be picked.
  expect(screen.getByRole('button', { name: 'Tuesday 1 December: no work' })).toHaveProperty('disabled', true);
});

test('Replay is hidden with reduced motion', async () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
  open();
  await screen.findByRole('heading', { name: 'Wednesday 2 December' });
  expect(screen.queryByRole('button', { name: 'Replay month' })).toBeNull();
});
