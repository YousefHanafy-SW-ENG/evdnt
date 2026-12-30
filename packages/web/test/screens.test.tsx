// @vitest-environment jsdom
import type { Project, StatsReply, WorkItem } from '@evdnt/server/types';
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createQueryClient } from '../src/lib/queries';
import { routes } from '../src/routes';

const shop = { id: 'p1', name: 'shop', color: 0 };
const api = { id: 'p2', name: 'api', color: 1 };
const story = (id: string, project: typeof shop, skills: string[], more: Partial<WorkItem> = {}): WorkItem => ({
  id,
  project,
  title: `Title ${id}`,
  type: 'Feature',
  problem: '',
  whatIDid: '',
  result: '',
  interviewStory: `Story ${id}`,
  interviewQuestion: `Question ${id}?`,
  resumeBullet: `Bullet ${id}`,
  tech: [],
  skills,
  star: true,
  usedInInterview: false,
  hidden: false,
  fromCommits: false,
  tool: null,
  editedFields: [],
  firstDate: '2026-12-02',
  lastDate: '2026-12-02',
  updatedAt: '',
  ...more,
});
const project = (ref: typeof shop): Project => ({
  ...ref,
  client: null,
  repoKey: `github.com/me/${ref.name}`,
  hidden: false,
  totals: { items: 2, activeDays: 1 },
  months: [{ month: '2026-12', items: 2, activeDays: 1 }],
  latest: { id: 'a', title: 'Title a', date: '2026-12-02' },
});

let items: WorkItem[];
let projects: Project[];
let stats: StatsReply;
let patches: unknown[];
let failure: string | undefined;

async function answer(path: string, init?: RequestInit): Promise<Response> {
  const { pathname, searchParams } = new URL(path, 'http://localhost');
  if (failure) return Response.json({ error: { code: 'internal', message: failure } }, { status: 500 });
  if (init?.method === 'PATCH') {
    const patch = JSON.parse(String(init.body)) as object;
    patches.push(patch);
    const change = <T extends { id: string }>(row: T): T => (pathname.endsWith(`/${row.id}`) ? { ...row, ...patch } : row);
    items = items.map(change);
    projects = projects.map(change);
    return Response.json([...items, ...projects].find((row) => pathname.endsWith(`/${row.id}`)));
  }
  if (pathname === '/api/status') return Response.json({ lastRunAt: null, unfinishedDays: 0, isAddingOlder: false, revision: '1' });
  if (pathname === '/api/stats') return Response.json(stats);
  if (pathname === '/api/items') return Response.json({ items: items.filter((i) => i.star || !searchParams.has('star')) });
  if (pathname === '/api/projects') {
    const hidden = searchParams.get('hidden') === 'true';
    return Response.json({ month: '2026-12', projects: projects.filter((p) => p.hidden === hidden) });
  }
  if (pathname === '/api/search') {
    const has = (text: string) => text.toLowerCase().includes(searchParams.get('q')!.toLowerCase());
    return Response.json({
      screens: has('Stats') ? [{ id: 'stats', title: 'Stats' }] : [],
      projects: [shop, api].filter((p) => has(p.name)),
      items: items.filter((i) => has(i.title)).map((i) => ({ ...i, date: i.lastDate })),
      reports: [],
    });
  }
  if (pathname === '/api/days') return Response.json({ month: null, totals: { items: 0, activeDays: 0 }, strip: [], days: [], fromCommits: [], months: [], projects: [shop, api] });
  throw new Error(`No answer for ${path}`);
}

function open(address: string) {
  const router = createMemoryRouter(routes, { initialEntries: [address] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { router, user: userEvent.setup() };
}

beforeEach(() => {
  items = [story('a', shop, ['Debugging']), story('b', api, ['debugging', 'Design']), story('c', shop, ['Design'])];
  projects = [project(shop), project(api)];
  stats = {
    totals: { items: 3, activeDays: 1, stars: 3, firstDate: '2026-12-02' },
    days: [{ date: '2026-12-02', items: 3 }],
    busiestWeekdays: [],
    byProject: [{ project: shop, items: 2 }, { project: api, items: 1 }],
    byType: [{ name: 'Feature', items: 3 }],
    byTech: [],
  };
  patches = [];
  failure = undefined;
  localStorage.clear();
  vi.stubGlobal('fetch', vi.fn(answer));
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('scrollTo', () => {});
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

test('search works by keyboard and opens the result in its place', async () => {
  const { router, user } = open('/stats');
  await user.keyboard('{Control>}k{/Control}');
  await user.type(await screen.findByRole('combobox'), 'a');
  // The screen, both projects with an a, and all entries.
  await screen.findByRole('option', { name: /Title a/ });
  await user.clear(screen.getByRole('combobox'));
  await user.type(screen.getByRole('combobox'), 'title');
  await waitFor(() => expect(screen.getAllByRole('option')).toHaveLength(3));
  await user.keyboard('{ArrowDown}{Enter}');
  await waitFor(() => expect(router.state.location.search).toBe('?month=2026-12&item=b'));
  expect(screen.queryByRole('combobox')).toBeNull();
});

test('search says when nothing matches', async () => {
  const { user } = open('/stats');
  await user.click(screen.getByRole('button', { name: 'Search' }));
  await user.type(await screen.findByRole('combobox'), 'zzz{Enter}');
  await screen.findByText(/Nothing matches/);
});

test('turning a project off explains first, and the card stays to turn it on again', async () => {
  const { user } = open('/projects');
  const card = within(await screen.findByRole('article', { name: 'shop' }));
  await user.click(card.getByRole('switch'));
  const question = within(screen.getByRole('alertdialog'));
  for (const text of [/2 entries are hidden/, /stops reading/, /Nothing is deleted/, /are not logged/]) question.getByText(text);
  await user.click(question.getByRole('button', { name: 'Keep it on' }));
  expect(patches).toEqual([]);
  await user.click(card.getByRole('switch'));
  await user.click(screen.getByRole('button', { name: 'Turn off' }));
  await user.click(await screen.findByRole('switch', { checked: false }));
  await waitFor(() => expect(screen.getAllByRole('switch', { checked: true })).toHaveLength(2));
  expect(patches).toEqual([{ hidden: true }, { hidden: false }]);
});

test('a card shows all work, and its bars open the month on the Timeline', async () => {
  projects = [
    {
      ...project(shop),
      totals: { items: 9, activeDays: 4 },
      months: [
        { month: '2026-12', items: 2, activeDays: 1 },
        { month: '2026-03', items: 3, activeDays: 1 },
        { month: '2025-12', items: 4, activeDays: 1 },
        // Its days still wait for their text.
        { month: '2025-11', items: 0, activeDays: 1 },
      ],
    },
    { ...project(api), hidden: true },
  ];
  const { router, user } = open('/projects');
  const card = within(await screen.findByRole('article', { name: 'shop' }));
  card.getByText('9 pieces of work');
  card.getByText('December 2025 to December 2026');
  const bars = within(card.getByRole('list', { name: 'Pieces of work per month' }));
  // Twelve months, so December 2025 only counts in the total.
  expect(bars.getAllByRole('link').map((bar) => bar.getAttribute('aria-label'))).toEqual(['March: 3 entries', 'December: 2 entries']);
  // A project that is off has nothing to open.
  const off = within(screen.getByRole('article', { name: 'api' }));
  expect(off.queryByRole('link')).toBeNull();
  await user.click(bars.getByRole('link', { name: 'March: 3 entries' }));
  expect(router.state.location.pathname + router.state.location.search).toBe('/?month=2026-03&project=p1');
});

test('a project gets another name and a client', async () => {
  const { user } = open('/projects');
  await user.click(await screen.findByRole('button', { name: 'Edit shop' }));
  await user.clear(screen.getByLabelText('Name'));
  expect(screen.getByRole('button', { name: 'Save' })).toHaveProperty('disabled', true);
  await user.type(screen.getByLabelText('Name'), 'Book shop');
  await user.type(screen.getByLabelText('Client'), 'Acme');
  await user.click(screen.getByRole('button', { name: 'Save' }));
  await screen.findByRole('article', { name: 'Book shop' });
  expect(patches).toEqual([{ name: 'Book shop', client: 'Acme' }]);
});

test('the story is hidden first, for every question', async () => {
  const { router, user } = open('/interview');
  await screen.findByRole('heading', { name: 'Question a?' });
  expect(screen.queryByText('Story a')).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Show story' }));
  screen.getByText('Story a');
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  await screen.findByRole('heading', { name: 'Question b?' });
  expect(screen.queryByText('Story b')).toBeNull();
  expect(router.state.location.search).toBe('?question=b');
  await user.click(screen.getByRole('button', { name: 'Mark as used' }));
  await screen.findByRole('img', { name: 'Used in an interview' });
  await user.click(screen.getByRole('link', { name: 'Debugging' }));
  // Both spellings of the skill count, and after the last question comes the first.
  screen.getByText('Question 1 of 2');
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  await user.click(screen.getByRole('button', { name: 'Next question' }));
  screen.getByText('Question 1 of 2');
});

test('without star stories, Interview prep says how to get one', async () => {
  items = items.map((item) => ({ ...item, star: false }));
  open('/interview');
  await screen.findByText(/press “Add star”/);
  expect(screen.getByRole('link', { name: 'Go to the Timeline' }).getAttribute('href')).toBe('/');
});

test('ticks and the text around them survive a filter and a refresh', async () => {
  const { user } = open('/bullets');
  await user.click(await screen.findByRole('checkbox', { name: /Bullet a/ }));
  await user.click(screen.getByRole('checkbox', { name: /Bullet b/ }));
  await user.type(screen.getByLabelText('Role'), 'Developer');
  await user.click(screen.getByRole('link', { name: 'api' }));
  expect(screen.queryByRole('checkbox', { name: /Bullet a/ })).toBeNull();
  const lines = () => within(screen.getByRole('region', { name: 'Preview' })).getAllByRole('listitem').map((l) => l.textContent);
  expect(lines()).toEqual(['Bullet a', 'Bullet b']);
  cleanup();
  items = items.filter((item) => item.id !== 'b');
  open('/bullets');
  await screen.findByText(/1 ticked bullet is not in your log now/);
  expect(lines()).toEqual(['Bullet a']);
  expect(screen.getByLabelText('Role')).toHaveProperty('value', 'Developer');
});

test('Stats has its numbers as text, and claims no weekday too early', async () => {
  open('/stats');
  await screen.findByText('3 pieces of work on 1 day since 2 December');
  screen.getByText('Your busiest weekday shows up after two weeks of work');
  screen.getByRole('row', { name: '2 December 3' });
  screen.getByText((_, element) => element?.tagName === 'LI' && element.textContent === 'shop2 pieces of work');
});

test.each(['/projects', '/interview', '/bullets', '/stats'])('%s has an error state that can try again', async (address) => {
  failure = 'The disk is full.';
  const { user } = open(address);
  await screen.findByText('The disk is full.');
  failure = undefined;
  await user.click(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(screen.queryByText('The disk is full.')).toBeNull());
});
