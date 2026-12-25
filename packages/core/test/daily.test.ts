import { chmodSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
  commits,
  days,
  meta,
  openDatabase,
  parseParts,
  projects,
  reports,
  runDaily,
  sessions,
  workItems,
  type DailyEvent,
  type Database,
} from '../src/index';
import { createHome, fail, item, mockAi } from './daily-setup';

let home: ReturnType<typeof createHome>;
let ai: ReturnType<typeof mockAi>;
let events: DailyEvent[];

const setNow = (at: string) => vi.setSystemTime(new Date(at.replace(' ', 'T')));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  home = createHome();
  ai = mockAi();
  setNow('2026-03-10 18:00');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  home.remove();
});

/** Runs evdnt and returns the number of AI calls for days. The calls for reports are in reports.test.ts. */
async function run(options: { days?: number } = {}) {
  events = [];
  const count = () => ai.dayInputs.length + ai.mergeInputs.length;
  const before = count();
  await runDaily({ provider: ai, ...options, onEvent: (e) => events.push(e) });
  return count() - before;
}

async function withDb<T>(use: (db: Database) => Promise<T>): Promise<T> {
  const db = await openDatabase();
  try {
    return await use(db);
  } finally {
    db.$client.close();
  }
}
const all = {
  items: () => withDb((db) => db.select().from(workItems).orderBy(workItems.id)),
  days: () => withDb((db) => db.select().from(days).orderBy(days.date)),
  sessions: () => withDb((db) => db.select().from(sessions).orderBy(sessions.externalId)),
  commits: () => withDb((db) => db.select().from(commits).orderBy(commits.committedAt)),
  projects: () => withDb((db) => db.select().from(projects).orderBy(projects.name)),
  meta: async () =>
    new Map((await withDb((db) => db.select().from(meta))).map((r) => [r.key, r.value])),
};
const titles = async () => (await all.items()).map((i) => i.title).sort();
const dates = async () => (await all.days()).map((d) => d.date);
const unfinished = async () =>
  [...(await all.meta())].filter(([k]) => k.startsWith('unfinished:')).map(([, reason]) => reason);
const lastRun = async () =>
  [...(await all.meta())].find(([k]) => k.startsWith('last_run_at:'))?.[1];
const change = (title: string, set: Partial<typeof workItems.$inferInsert>) =>
  withDb((db) => db.update(workItems).set(set).where(eq(workItems.title, title)));
const everything = () =>
  withDb(async (db) => {
    const tables = [projects, sessions, commits, days, workItems, reports, meta];
    const rows = await Promise.all(tables.map((t) => db.select().from(t)));
    rows[6] = rows[6]!.filter((r) => !(r as { key: string }).key.startsWith('last_run_at:'));
    return rows;
  });

describe('which days', () => {
  const work = (...list: string[]) =>
    list.forEach((date) => home.prompt(`s-${date}`, 'shop', `${date} 10:00`, `work on ${date}`));

  test('without a last run, the last 7 days', async () => {
    work('2026-03-03', '2026-03-04', '2026-03-10');
    await run();
    expect(await dates()).toEqual(['2026-03-04', '2026-03-10']);
    expect(await lastRun()).toBe(new Date('2026-03-10T18:00').toISOString());
  });

  test('then every day since the last run, that day included', async () => {
    work('2026-03-10');
    await run();
    home.prompt('late', 'shop', '2026-03-10 23:30', 'late work');
    work('2026-03-12', '2026-03-25');
    setNow('2026-03-25 18:00');
    expect(await run()).toBeGreaterThanOrEqual(3);
    expect(await dates()).toEqual(['2026-03-10', '2026-03-12', '2026-03-25']);
    expect(ai.dayInputs.some((i) => i.includes('late work') && i.includes('work on 2026-03-10'))).toBe(true);
  });

  test('--days covers that many days, and never hides a gap from the next run', async () => {
    work('2026-03-05', '2026-03-09', '2026-03-10');
    await run({ days: 2 });
    expect(await dates()).toEqual(['2026-03-09', '2026-03-10']);
    expect(await lastRun()).toBeUndefined();
    await run();
    expect(await dates()).toEqual(['2026-03-05', '2026-03-09', '2026-03-10']);
    work('2026-02-15');
    await run({ days: 30 });
    expect(await dates()).toContain('2026-02-15');
    expect(await lastRun()).toBeDefined();
  });

  test('each session folder has its own last run', async () => {
    work('2026-03-10');
    await run();
    const sources = ['.claude', '.claude-work'].map((path) => ({
      tool: 'claude_code',
      label: path,
      path: `~/${path}`,
    }));
    home.write('.evdnt/config.json', JSON.stringify({ sources }));
    const row = { type: 'user', uuid: 'w', timestamp: '2026-03-06T15:00:00Z', cwd: join(home.home, 'app') };
    home.write(
      '.claude-work/projects/p/w.jsonl',
      JSON.stringify({ ...row, message: { content: 'work account' } }),
    );
    expect(await run()).toBe(1);
    expect((await all.sessions()).map((s) => s.account).sort()).toEqual(['.claude-work', 'personal']);
  });

  test('last_run_at stays when a session file cannot be read', async () => {
    work('2026-03-09', '2026-03-10');
    const file = join(home.home, home.transcript('s-2026-03-09'));
    chmodSync(file, 0o000);
    await run();
    chmodSync(file, 0o600);
    expect(events).toContainEqual({ type: 'warning', text: expect.stringContaining(file) });
    expect(await dates()).toEqual(['2026-03-10']);
    expect(await lastRun()).toBeUndefined();
  });
});

describe('running again', () => {
  test('makes no AI call and changes nothing', async () => {
    home.git('shop', '2026-03-09 09:00', 'init', '-q', '-b', 'main');
    home.git('shop', '2026-03-09 11:00', 'commit', '-q', '--allow-empty', '-m', 'Mail a@b.com');
    home.prompt('a', 'shop', '2026-03-09 10:00', 'cart, for jane@example.com');
    home.prompt('a', 'shop', '2026-03-10 10:00', 'cart again');
    expect(await run()).toBe(3);
    const before = await everything();
    expect(await run()).toBe(0);
    expect(await run({ days: 7 })).toBe(0);
    expect(await everything()).toEqual(before);
    expect(events.filter((e) => e.type === 'day')).toEqual([]);
  });

  test('new work summarizes that whole day again and replaces only its entries', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'yesterday');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'morning');
    ai.onDay = (input) => [item(input.includes('yesterday') ? 'Old' : 'Draft')];
    await run();
    home.prompt('c', 'shop', '2026-03-10 15:00', 'afternoon');
    ai.onDay = () => [item('Final 1'), item('Final 2')];
    expect(await run()).toBe(2);
    expect(ai.dayInputs.at(-1)).toMatch(/morning[\s\S]*afternoon/);
    expect(await titles()).toEqual(['Final 1', 'Final 2', 'Old']);
    expect(await all.days()).toHaveLength(2);
  });

  test('a session of several days is one row with one part per day', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'day one');
    home.prompt('a', 'shop', '2026-03-10 10:00', 'day two');
    home.prompt('a', 'shop', '2026-03-10 11:00', 'more');
    await run();
    const [session, ...others] = await all.sessions();
    expect(others).toEqual([]);
    expect(session).toMatchObject({
      promptCount: 3,
      startedAt: new Date('2026-03-09T10:00'),
      endedAt: new Date('2026-03-10T11:00'),
    });
    const parts = parseParts(session!.extractText);
    expect(Object.keys(parts)).toEqual(['2026-03-09', '2026-03-10']);
    expect(parts['2026-03-09']!.text).toBe('User: day one');
    expect(ai.dayInputs[0]).not.toContain('day two');
  });

  test('work from a deleted transcript still counts when the day is redone', async () => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'first session');
    await run();
    rmSync(join(home.home, home.transcript('a')));
    expect(await run()).toBe(0);
    home.prompt('b', 'shop', '2026-03-10 12:00', 'second session');
    await run();
    expect(ai.dayInputs.at(-1)).toMatch(/first session[\s\S]*second session/);
  });
});

describe('entries the user touched', () => {
  test.each([
    ['starred', { star: true }],
    ['used in an interview', { usedInInterview: true }],
    ['hidden', { hidden: true }],
    ['edited', { editedFields: ['title'] }],
  ])('%s entries are kept', async (_name, set) => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'morning');
    ai.onDay = () => [item('Mine'), item('Plain')];
    await run();
    await change('Mine', set);
    const mine = (await all.items()).find((i) => i.title === 'Mine');
    home.prompt('a', 'shop', '2026-03-10 15:00', 'afternoon');
    ai.onDay = () => [item('New')];
    await run();
    expect(await titles()).toEqual(['Mine', 'New']);
    expect(await all.items()).toContainEqual(mine);
  });

  test.each([['whatIDid'], ['what_i_did']])('a field in edited_fields stays (%s)', async (field) => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'morning');
    await run();
    await change('Cart', { whatIDid: 'My own words', editedFields: [field] });
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Cart, whole day') }];
    for (const hour of [15, 16]) {
      home.prompt('a', 'shop', `2026-03-10 ${hour}:00`, 'more');
      await run();
      expect(await all.items()).toMatchObject([
        { title: 'Cart, whole day', whatIDid: 'My own words', editedFields: [field] },
      ]);
    }
  });

  test('new work is never added to a hidden entry', async () => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'morning');
    await run();
    await change('Cart', { hidden: true });
    const [hidden] = await all.items();
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Swallowed') }];
    home.prompt('a', 'shop', '2026-03-10 15:00', 'afternoon');
    ai.onDay = () => [item('New')];
    await run();
    expect(await all.items()).toMatchObject([hidden, { title: 'New', hidden: false }]);
  });

  test('an entry hidden after a merge gets its own text back, and the new work is shown', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'day one');
    home.prompt('a', 'shop', '2026-03-10 10:00', 'day two');
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Both days') }];
    await run();
    await change('Both days', { hidden: true });
    home.prompt('a', 'shop', '2026-03-10 15:00', 'more');
    ai.onDay = () => [item('New')];
    await run();
    expect(await all.items()).toMatchObject([
      { title: 'Cart', hidden: true, lastDate: '2026-03-09' },
      { title: 'New', hidden: false },
    ]);
  });

  test('a star set while the AI is writing is respected', async () => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'morning');
    await run();
    home.prompt('a', 'shop', '2026-03-10 15:00', 'afternoon');
    ai.onDay = async () => {
      await change('Cart', { star: true });
      return [item('New')];
    };
    await run();
    expect(await titles()).toEqual(['Cart', 'New']);
  });
});

describe('merge', () => {
  test('one call for all new entries, only with entries from the last 30 days', async () => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'x');
    home.prompt('z', 'blog', '2026-03-10 10:00', 'x');
    expect(await run()).toBe(2);
    expect(ai.mergeInputs).toHaveLength(0);

    setNow('2026-04-20 18:00');
    home.prompt('b', 'shop', '2026-04-20 10:00', 'x');
    expect(await run()).toBe(1);

    setNow('2026-04-21 18:00');
    home.prompt('c', 'shop', '2026-04-21 10:00', 'x');
    ai.onDay = () => [item('One'), item('Two'), item('Three')];
    expect(await run()).toBe(2);
    expect(ai.mergeInputs).toHaveLength(1);
    expect(ai.mergeInputs[0]!.match(/<new>/g)).toHaveLength(3);
    expect(ai.mergeInputs[0]!.match(/<existing>/g)).toHaveLength(1);
  });

  test('a match updates the older entry with the combined text', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'x');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'y');
    ai.onDay = (input) => (input.includes('User: x') ? [item('Cart')] : [item('Cart 2'), item('Login')]);
    ai.onMerge = () => [
      { existing: 1, new: [1], combined: item('Cart', { what_i_did: 'Both days', type: 'Bug fix' }) },
    ];
    await run();
    expect(ai.mergeInputs[0]).toContain('Work on Cart');
    expect(await all.items()).toMatchObject([
      { title: 'Cart', type: 'Bug fix', whatIDid: 'Both days', firstDate: '2026-03-09', lastDate: '2026-03-10' },
      { title: 'Login', firstDate: '2026-03-10', lastDate: '2026-03-10' },
    ]);
    expect(events.filter((e) => e.type === 'day').at(-1)).toMatchObject({
      items: [{ title: 'Cart', isUpdate: true }, { title: 'Login', isUpdate: false }],
    });
  });

  test('redoing a day does not merge it twice, and drops a match that is gone', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'x');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'y');
    ai.onDay = (input) => [item(input.includes('User: x') ? 'Cart' : 'Again')];
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Merged') }];
    await run();
    expect(await titles()).toEqual(['Merged']);

    home.prompt('b', 'shop', '2026-03-10 12:00', 'z');
    ai.onMerge = () => [];
    await run();
    expect(ai.mergeInputs.at(-1)).toContain('Work on Cart');
    expect(ai.mergeInputs.at(-1)).not.toContain('Merged');
    expect(await all.items()).toMatchObject([
      { title: 'Cart', firstDate: '2026-03-09', lastDate: '2026-03-09' },
      { title: 'Again' },
    ]);
  });

  test('redoing a day keeps an entry that a later day continued', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'x');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'y');
    ai.onDay = (input) => [item(input.includes('User: x') ? 'Cart' : 'More cart')];
    ai.onMerge = () => [{ existing: 1, new: [1], combined: item('Both days') }];
    await run();
    home.prompt('a', 'shop', '2026-03-09 23:00', 'late');
    await run({ days: 7 });
    expect(ai.mergeInputs.at(-1)).toContain('Both days');
    expect(await all.items()).toMatchObject([
      { title: 'Both days', firstDate: '2026-03-09', lastDate: '2026-03-10' },
    ]);
  });
});

describe('failures', () => {
  test('AI failure: stats saved, day marked, others saved, retried even when out of the window', async () => {
    home.prompt('a', 'shop', '2026-03-08 10:00', 'bad day');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'good day');
    ai.onDay = (input) => (input.includes('bad day') ? fail('timeout', 'Too slow') : [item('Good')]);
    await run();
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'day', date: '2026-03-08', unfinished: 'Too slow' }),
    );
    expect(await titles()).toEqual(['Good']);
    expect(await all.sessions()).toHaveLength(2);
    expect(await all.days()).toMatchObject([{ summaryMd: '' }, { summaryMd: 'I worked.' }]);
    expect(await unfinished()).toEqual(['Too slow']);

    setNow('2026-03-20 18:00');
    ai.onDay = () => [item('Recovered')];
    await run();
    expect(await titles()).toEqual(['Good', 'Recovered']);
    expect(await unfinished()).toEqual([]);
    expect(await run()).toBe(0);
  });

  test('after a usage limit the AI is not asked again in this run', async () => {
    for (const day of ['08', '09', '10']) home.prompt(day, 'shop', `2026-03-${day} 10:00`, 'x');
    ai.onDay = () => fail('usage_limit', 'Limit reached');
    expect(await run()).toBe(1);
    expect(await unfinished()).toEqual(['Limit reached', 'Limit reached', 'Limit reached']);
    expect(await all.sessions()).toHaveLength(3);
  });

  test.each(['day', 'merge'])('a failed %s call keeps the older text and entries', async (step) => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'x');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'y');
    await run();
    const before = [await all.items(), await all.days()];
    home.prompt('b', 'shop', '2026-03-10 12:00', 'z');
    if (step === 'day') ai.onDay = () => fail('timeout', 'Too slow');
    else ai.onMerge = () => fail('timeout', 'Too slow');
    await run();
    expect([await all.items(), await all.days()]).toEqual(before);
    expect(await unfinished()).toEqual(['Too slow']);
  });

  test('a failed save leaves nothing of that day, and the others are saved', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'bad');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'good');
    ai.onDay = (input) => (input.includes('bad') ? [item('First'), item('Broken')] : [item('Good')]);
    await withDb((db) =>
      db.run(`CREATE TRIGGER broken BEFORE INSERT ON work_items WHEN NEW.title = 'Broken'
              BEGIN SELECT RAISE(ABORT, 'disk is full'); END`),
    );
    await run();
    expect(await titles()).toEqual(['Good']);
    expect((await all.sessions()).map((s) => s.externalId)).toEqual(['b']);
    expect(await dates()).toEqual(['2026-03-10']);
    expect(await unfinished()).toEqual([expect.stringContaining('disk is full')]);
    expect(JSON.stringify(events)).not.toContain('Work on');

    await withDb((db) => db.run('DROP TRIGGER broken'));
    await run();
    expect(await titles()).toEqual(['Broken', 'First', 'Good']);
    expect(await unfinished()).toEqual([]);
  });

  test('nothing of a day is in the database before the day is complete', async () => {
    home.prompt('a', 'shop', '2026-03-09 10:00', 'x');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'y');
    const seen: unknown[] = [];
    ai.onDay = async () => {
      seen.push([await dates(), (await all.sessions()).length, (await all.items()).length]);
      return [item('Cart')];
    };
    await run();
    expect(seen).toEqual([
      [[], 0, 0],
      [['2026-03-09'], 1, 1],
    ]);
  });

  test('a second run at the same time stops with a clear message', async () => {
    home.prompt('a', 'shop', '2026-03-10 10:00', 'x');
    let second: Promise<unknown> | undefined;
    ai.onDay = async () => {
      second = runDaily({ provider: mockAi() });
      await second.catch(() => {});
      return [item('Cart')];
    };
    await run();
    await expect(second).rejects.toThrow('evdnt is already running');
    expect(await titles()).toEqual(['Cart']);
    expect(await run()).toBe(0);
  });
});

describe('commits', () => {
  beforeEach(() => {
    home.git('shop', '2026-03-10 08:00', 'init', '-q', '-b', 'main');
    home.prompt('a', 'shop', '2026-03-10 10:00', 'x');
  });
  const commit = (at: string, message: string, ...args: string[]) =>
    home.git('shop', at, 'commit', '-q', '--allow-empty', '-m', message, ...args);

  test('messages are redacted before saving', async () => {
    commit('2026-03-10 11:00', 'Fix cart\n\nCo-authored-by: Bob <bob@example.com>');
    await run();
    const [saved] = await all.commits();
    expect(saved!.message).toBe('Fix cart\n\nCo-authored-by: Bob <[redacted: email]>');
  });

  test('a rebased commit counts once, in one run and across runs', async () => {
    commit('2026-03-10 11:00', 'Fix cart');
    home.git('shop', '2026-03-10 11:00', 'branch', 'old');
    const amend = (at: string) =>
      home.git('shop', at, 'commit', '-q', '--amend', '--allow-empty', '--no-edit', '--date', new Date('2026-03-10T11:00').toISOString());
    amend('2026-03-10 12:00');
    await run();
    expect(await all.commits()).toHaveLength(1);
    expect(ai.dayInputs[0]!.match(/<commit>/g)).toHaveLength(1);
    amend('2026-03-10 13:00');
    home.git('shop', '2026-03-10 13:00', 'branch', '-D', 'old');
    expect(await run()).toBe(0);
    expect(await all.commits()).toHaveLength(1);
  });

  test('emails in config.json count as mine', async () => {
    commit('2026-03-10 11:00', 'Web edit', '--author=Me <1+me@users.noreply.example.com>');
    await run();
    expect(await all.commits()).toEqual([]);
    home.write('.evdnt/config.json', JSON.stringify({ emails: ['1+me@users.noreply.example.com'] }));
    expect(await run()).toBe(1);
    expect((await all.commits()).map((c) => c.message)).toEqual(['Web edit']);
  });

  test('a day with only commits is a project day too', async () => {
    commit('2026-03-09 11:00', 'Quiet day');
    await run();
    expect(await dates()).toEqual(['2026-03-09', '2026-03-10']);
  });
});

test.each([
  ['{', 'is not valid JSON'],
  ['{"emails": "me"}', 'emails'],
])('a broken config.json stops with its reason: %s', async (content, reason) => {
  home.write('.evdnt/config.json', content);
  await expect(run()).rejects.toThrow(reason);
});

describe('projects', () => {
  test('a session in the home folder goes to the one repo it changed, or to Other', async () => {
    for (const repo of ['Shop', 'blog']) home.git(repo, '2026-03-10 08:00', 'init', '-q');
    home.git('Shop', '2026-03-10 08:00', 'remote', 'add', 'origin', 'git@github.com:me/shop.git');
    home.prompt('one', '', '2026-03-10 10:00', 'one repo');
    home.edit('one', '', '2026-03-10 10:01', 'Shop/src/new/file.ts');
    home.edit('one', '', '2026-03-10 10:02', '.claude/notes.md');
    home.prompt('two', '', '2026-03-10 11:00', 'two repos');
    home.edit('two', '', '2026-03-10 11:01', 'Shop/a.ts');
    home.edit('two', '', '2026-03-10 11:02', 'blog/a.ts');
    home.prompt('none', '', '2026-03-10 12:00', 'just a question');
    await run();
    const list = await all.projects();
    expect(list.map((p) => [p.name, p.repoKey])).toEqual([
      ['Other', 'other'],
      ['Shop', 'github.com/me/shop'],
    ]);
    const nameOf = (id: string) => list.find((p) => p.id === id)!.name;
    expect((await all.sessions()).map((s) => [s.externalId, nameOf(s.projectId)])).toEqual([
      ['none', 'Other'],
      ['one', 'Shop'],
      ['two', 'Other'],
    ]);
  });

  test('a session that finds its repo later leaves nothing behind in Other', async () => {
    home.git('shop', '2026-03-10 08:00', 'init', '-q');
    home.prompt('a', '', '2026-03-10 10:00', 'start');
    await run();
    home.edit('a', '', '2026-03-10 11:00', 'shop/a.ts');
    await run();
    const shop = (await all.projects()).find((p) => p.name === 'shop')!;
    expect((await all.days()).map((d) => d.projectId)).toEqual([shop.id]);
    expect((await all.items()).map((i) => i.projectId)).toEqual([shop.id]);
    expect(await run()).toBe(0);
  });

  test('a move between projects updates the old project first, so a stopped run can finish it', async () => {
    home.git('shop', '2026-03-10 08:00', 'init', '-q');
    home.prompt('a', '', '2026-03-10 09:00', 'moves');
    home.prompt('b', '', '2026-03-10 10:00', 'stays');
    home.prompt('c', 'shop', '2026-03-10 08:30', 'in the repo');
    // Another laptop's session, only in the database, puts the new project first in the list.
    await run();
    rmSync(join(home.home, home.transcript('c')));
    home.edit('a', '', '2026-03-10 11:00', 'shop/a.ts');
    await run();
    expect(events.filter((e) => e.type === 'day').map((e) => e.project)).toEqual(['Other', 'shop']);
  });

  test('a removed worktree inside the repo still belongs to the repo', async () => {
    home.git('shop', '2026-03-10 08:00', 'init', '-q');
    home.prompt('a', 'shop/.claude/worktrees/fix', '2026-03-10 10:00', 'x');
    await run();
    expect((await all.projects()).map((p) => p.name)).toEqual(['shop']);
  });

  test('a hidden project is never sent to the AI or saved', async () => {
    home.git('secret', '2026-03-10 08:00', 'init', '-q');
    home.git('secret', '2026-03-10 09:00', 'commit', '-q', '--allow-empty', '-m', 'Hidden commit');
    home.prompt('a', 'secret', '2026-03-10 10:00', 'x');
    home.prompt('b', 'shop', '2026-03-10 10:00', 'y');
    await withDb((db) =>
      db.insert(projects).values({ name: 'secret', repoKey: join(home.home, 'secret'), hidden: true }),
    );
    expect(await run()).toBe(1);
    expect(ai.dayInputs[0]).toContain('Project: shop');
    expect((await all.sessions()).map((s) => s.externalId)).toEqual(['b']);
    expect(await all.commits()).toEqual([]);
  });
});

test('secrets never reach the AI or the database file', async () => {
  const secret = `sk-ant-${'a1B2'.repeat(8)}`;
  home.prompt('a', 'shop', '2026-03-10 10:00', `use ${secret}`);
  await run();
  expect(ai.dayInputs[0]).toContain('[redacted: api key]');
  expect(ai.dayInputs[0]).not.toContain(secret);
  expect(readFileSync(join(home.home, '.evdnt', 'evdnt.db')).includes(secret)).toBe(false);
});

test('says what it is doing', async () => {
  home.prompt('a', 'shop', '2026-03-10 10:00', 'x');
  await run();
  expect(events.filter((e) => e.type === 'progress').map((e) => e.text)).toEqual([
    'Reading sessions',
    'Reading git commits',
    'shop, 2026-03-10 (1 of 1): writing the summary',
  ]);
});
