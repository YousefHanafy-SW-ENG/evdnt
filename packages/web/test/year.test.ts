import { expect, test } from 'vitest';
import { blockSize } from '../src/stats/month-blocks';

test('blocks keep the size of the design until the busiest month needs smaller ones', () => {
  expect(blockSize(0)).toBe(19);
  expect(blockSize(33)).toBe(19);
  expect(blockSize(34)).toBeLessThan(19);
  // Every block still fits in the room for one month.
  for (const most of [34, 60, 120, 300]) {
    const size = blockSize(most);
    const perRow = Math.floor(69 / (size + 4));
    expect(Math.ceil(most / perRow) * (size + 4) - 4).toBeLessThanOrEqual(249);
  }
});
