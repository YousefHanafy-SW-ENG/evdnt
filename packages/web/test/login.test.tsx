// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { setAccess } from '../src/lib/access';
import { createQueryClient } from '../src/lib/queries';
import { routes } from '../src/routes';

let isLoggedIn: boolean;
let loginReply: () => Response;
let sent: string[];

const refuse = (status: number, code: string, message: string, headers = {}) =>
  Response.json({ error: { code, message } }, { status, headers });

beforeEach(() => {
  isLoggedIn = false;
  sent = [];
  loginReply = () => refuse(401, 'wrong_password', 'Wrong password. 4 tries left.');
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    if (path === '/api/login') {
      sent.push(String(init!.body));
      return loginReply();
    }
    if (path === '/api/logout') {
      isLoggedIn = false;
      return Response.json({ ok: true });
    }
    if (!isLoggedIn) return refuse(401, 'not_logged_in', 'Log in first.');
    if (path === '/api/status') return Response.json({ lastRunAt: null, unfinishedDays: 0, canLogOut: true });
    return Response.json({ month: null, projects: [] });
  });
  const router = createMemoryRouter(routes, { initialEntries: ['/projects'] });
  render(
    <QueryClientProvider client={createQueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
});
afterEach(() => {
  cleanup();
  act(() => setAccess({ state: 'open' }));
  vi.unstubAllGlobals();
});

test('shows only the login, then the page that was asked for, and logs out again', async () => {
  const user = userEvent.setup();
  const input = await screen.findByLabelText('Password');
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(input).toHaveProperty('type', 'password');

  await user.type(input, 'wrong{Enter}');
  expect((await screen.findByText('Wrong password. 4 tries left.')).getAttribute('role')).toBe('alert');
  expect(input).toHaveProperty('value', '');
  await user.click(screen.getByRole('button', { name: 'Show password' }));
  expect(input).toHaveProperty('type', 'text');

  loginReply = () => {
    isLoggedIn = true;
    return Response.json({ ok: true });
  };
  await user.type(input, 'right{Enter}');
  await screen.findByRole('heading', { name: 'Projects' });
  expect(sent).toEqual(['{"password":"wrong"}', '{"password":"right"}']);

  await user.click(screen.getByRole('button', { name: 'Log out' }));
  await screen.findByLabelText('Password');
  expect(screen.queryByRole('heading', { name: 'Projects' })).toBeNull();
});

test('is locked for as long as the server says', async () => {
  const user = userEvent.setup();
  loginReply = () => refuse(429, 'too_many_tries', 'Too many tries. Wait 1 minute, then try again.', { 'retry-after': '1' });
  const input = await screen.findByLabelText('Password');
  await user.type(input, 'wrong{Enter}');
  await screen.findByText(/Too many tries/);
  expect(input).toHaveProperty('disabled', true);
  await vi.waitFor(() => expect(input).toHaveProperty('disabled', false), 3000);
});

test('says when the page is older than the laptop', async () => {
  await screen.findByLabelText('Password');
  loginReply = () => refuse(503, 'old_version', 'Your laptop has a newer evdnt than this page.');
  await userEvent.type(screen.getByLabelText('Password'), 'x{Enter}');
  await screen.findByRole('heading', { name: 'This page needs an update' });
});
