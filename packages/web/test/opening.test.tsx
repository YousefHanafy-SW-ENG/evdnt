// @vitest-environment jsdom
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { shouldPlayOpening } from '../src/components/opening';

const motion = (isReduced: boolean) =>
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: isReduced && query.includes('reduce') }));

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.resetModules();
});

test('plays once a day, and again the next day', () => {
  motion(false);
  expect(shouldPlayOpening('2026-12-30')).toBe(true);
  expect(shouldPlayOpening('2026-12-30')).toBe(false);
  expect(shouldPlayOpening('2026-12-31')).toBe(true);
});

test('never plays with reduced motion, without matchMedia, or without storage', () => {
  motion(true);
  expect(shouldPlayOpening('2026-12-30')).toBe(false);
  vi.unstubAllGlobals();
  vi.stubGlobal('matchMedia', undefined);
  expect(shouldPlayOpening('2026-12-30')).toBe(false);
  motion(false);
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  expect(shouldPlayOpening('2026-12-30')).toBe(false);
  vi.restoreAllMocks();
});

async function openingOnce() {
  motion(false);
  const { Opening } = await import('../src/components/opening');
  render(<Opening />);
}

test('a key skips it', async () => {
  await openingOnce();
  expect(screen.getByRole('button', { name: 'Skip the opening' })).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByRole('button', { name: 'Skip the opening' })).toBeNull();
});

test('a click skips it, and it ends by itself after about 2.3 seconds', async () => {
  vi.useFakeTimers();
  await openingOnce();
  fireEvent.click(screen.getByRole('button', { name: 'Skip the opening' }));
  expect(screen.queryByRole('button', { name: 'Skip the opening' })).toBeNull();

  localStorage.clear();
  vi.resetModules();
  await openingOnce();
  expect(screen.getByRole('button', { name: 'Skip the opening' })).toBeTruthy();
  act(() => vi.advanceTimersByTime(2300));
  expect(screen.queryByRole('button', { name: 'Skip the opening' })).toBeNull();
});
