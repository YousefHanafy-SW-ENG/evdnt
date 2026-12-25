// @vitest-environment jsdom
import type { DaysReply, ItemPatch, WorkItem } from '@evdnt/server/types';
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
  editedFields: [],
  firstDate: '2026-12-02',
  lastDate: '2026-12-02',
  updatedAt: '2026-12-02T10:00:00.000Z',
});

let items: WorkItem[];
let patches: ItemPatch[];
let failure: string | undefined;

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
  if (url.pathname === '/api/status') return Response.json({ lastRunAt: null, unfinishedDays: 0 });
  const listed = items.filter((item) => !item.hidden);
  const totals = { items: listed.length, activeDays: 1 };
  const day = { project: shop, summary: 'A good day.', commits: 1, unfinished: null };
  const reply: DaysReply =
    items.length === 0
      ? { month: null, totals: { items: 0, activeDays: 0 }, strip: [], days: [], months: [], projects: [] }
      : {
          month: '2026-12',
          totals,
          strip: [{ date: '2026-12-02', items: listed.length, stars: 0 }],
          days: [{ date: '2026-12-02', projects: [day], items: listed }],
          months: [{ month: '2026-12', ...totals }, { month: '2026-10', items: 1, activeDays: 1 }],
          projects: [shop],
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
  vi.stubGlobal('fetch', vi.fn(answer));
  const list = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal('matchMedia', () => list);
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('shows the month, and the newest entry beside the list', async () => {
  open();
  expect(screen.getByRole('status', { name: 'Loading your work' })).toBeTruthy();
  await screen.findByText('2 pieces of work across 1 day');
  expect(screen.getByRole('heading', { name: 'Wednesday 2 December' })).toBeTruthy();
  expect(entry().getByRole('heading', { name: 'Cart' })).toBeTruthy();
  // The step skips November, because it has no work.
  expect(screen.getByRole('link', { name: /Previous month, October/ })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Next month' })).toHaveProperty('disabled', true);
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
  open();
  await screen.findByText(/^Written from your git commits/);
  expect(screen.getAllByText('shop, bug fix, from commits').length).toBeGreaterThan(0);
});

test('Hide removes the entry, and Undo brings it back', async () => {
  const { user } = open();
  await user.click(await screen.findByRole('button', { name: 'Hide' }));
  await screen.findByText('1 piece of work across 1 day');
  expect(screen.queryByRole('link', { name: /Cart/ })).toBeNull();
  await user.click(await screen.findByRole('button', { name: 'Undo' }));
  await screen.findByRole('link', { name: /Cart/ });
  expect(patches).toEqual([{ hidden: true }, { hidden: false }]);
});

test('a toggle that cannot be saved goes back', async () => {
  const { user } = open();
  const star = await screen.findByRole('button', { name: 'Add star' });
  failure = 'The disk is full.';
  await user.click(star);
  await screen.findByText('Not saved. The disk is full.');
  expect(screen.getByRole('button', { name: 'Add star' })).toBeTruthy();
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
