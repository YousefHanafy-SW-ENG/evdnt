import { expect, test } from 'vitest';
import { createProgram } from '../src/program';

function listedCommands(showExtras: boolean): string[] {
  let help = '';
  const program = createProgram({ showExtras });
  program.configureOutput({ writeOut: (text) => (help += text), getOutHelpWidth: () => 200 });
  program.outputHelp();
  const section = help.split('Commands:\n')[1]?.trimEnd().split('\n\n')[0] ?? '';
  return section.split('\n').map((line) => line.trim().split(/\s{2,}/)[0] ?? '');
}

test('--help lists exactly the three main commands', () => {
  expect(listedCommands(false)).toEqual(['evdnt', 'evdnt online', 'evdnt doctor']);
});

test('--help --all adds the extras', () => {
  expect(listedCommands(true)).toEqual([
    'evdnt',
    'evdnt online',
    'evdnt doctor',
    'evdnt folder <path> <label>',
    'evdnt email <address>',
    'evdnt report <period> [date]',
    'evdnt export',
    'evdnt import <file>',
  ]);
});

test('--days and --no-open appear only with --all', () => {
  const plain = createProgram().helpInformation();
  const all = createProgram({ showExtras: true }).helpInformation();
  for (const flag of ['--days', '--no-open', '--yes']) {
    expect(plain).not.toContain(flag);
    expect(all).toContain(flag);
  }
});
