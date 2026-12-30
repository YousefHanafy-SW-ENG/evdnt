import { createInterface } from 'node:readline';
import {
  experimentalNotice,
  HISTORY_DAYS,
  isFirstRun,
  isHistoryChosen,
  previewHistory,
  saveFolders,
  shortenHome,
  TOOL_NAMES,
  type AiProvider,
  type AiSetup,
  type AiStatus,
  type Estimate,
  type SessionTool,
} from '@evdnt/core';
import { createProgress } from './progress';
import { plural } from './text';

/** One AI call takes about this long. */
const SECONDS_PER_CALL = 13;

export interface Terminal {
  /** Whether someone can read the message and answer. */
  isInteractive(): boolean;
  /** Resolves to undefined after Ctrl+C. */
  ask(question: string): Promise<string | undefined>;
}

export const terminal: Terminal = {
  isInteractive: () => Boolean(process.stdin.isTTY && process.stdout.isTTY),
  ask: (question) =>
    new Promise((resolve) => {
      const input = createInterface({ input: process.stdin, output: process.stdout });
      const finish = (answer: string | undefined) => {
        resolve(answer);
        input.close();
      };
      input.on('SIGINT', () => finish(undefined));
      input.on('close', () => finish(undefined));
      input.question(question, (text) => finish(text.trim()));
    }),
};

const CHOICES = [
  { days: HISTORY_DAYS, name: 'The full year' },
  { days: 30, name: 'The last 30 days' },
  { days: 7, name: 'The last 7 days' },
];

export interface Start {
  /** The answer, in days. Not set when there was nothing to ask. */
  history?: number;
  /** Replaced by `history` in the first run. */
  days?: number;
}

/**
 * The only question evdnt asks, once per laptop: how far back to go, after showing what there is and
 * who will read it. A log from before this question gets it once too. Returns undefined to stop.
 * Until the answer, nothing is saved or sent.
 */
export async function confirmStart(
  { days, yes }: { days?: number; yes: boolean },
  setup: AiSetup,
  user: Terminal,
): Promise<Start | undefined> {
  const isFirst = await isFirstRun();
  if (!isFirst) {
    // A script goes on as always; the question waits for someone who can answer it.
    const canAsk = yes || user.isInteractive();
    if (days || !canAsk || (await isHistoryChosen())) return { days };
  }

  const progress = createProgress();
  progress.show('Looking for your work');
  const found = await previewHistory(Math.max(days ?? 0, HISTORY_DAYS)).catch((error: unknown) => {
    progress.stop();
    throw error;
  });
  const tools = [...new Set(found.folders.map((f) => f.tool))];
  const writers = new Map<AiProvider, SessionTool[]>();
  for (const tool of tools) {
    const ai = setup.writer(tool);
    if (ai) writers.set(ai, [...(writers.get(ai) ?? []), tool]);
  }
  const asked = [...new Set([...writers.keys(), ...(setup.main ? [setup.main] : [])])];
  const statuses = new Map(
    await Promise.all(asked.map(async (ai) => [ai, await ai.check()] as const)).finally(() => progress.stop()),
  );
  if (found.folders.length === 0) {
    // With a log, the run itself says that the folder is missing.
    if (!isFirst) return { days };
    const places = found.searched.map(shortenHome).join(', ');
    throw new Error(
      `No sessions found in ${places}. Use Claude Code, Codex CLI or Antigravity first, or add a folder with: evdnt folder <path> <label>`,
    );
  }
  const all = found.estimate(days ?? HISTORY_DAYS);
  if (!isFirst && all.projectDays + all.months === 0) return { history: HISTORY_DAYS };

  const byTool = new Map<SessionTool, string[]>();
  for (const folder of found.folders) {
    byTool.set(folder.tool, [...(byTool.get(folder.tool) ?? []), shortenHome(folder.path)]);
  }
  const from = [...byTool]
    .map(([tool, paths]) => `${TOOL_NAMES[tool]} (${paths.join(', ')})`)
    .join(', ');
  const missing = isFirst ? '' : ' with work that is not in your log yet';
  console.log(`Found ${plural(all.projects, 'project')}${missing}, from ${from}.`);
  const mainTool = setup.main && tools.find((tool) => setup.writer(tool) === setup.main);
  const experimental = experimentalNotice([...tools, ...(mainTool ? [mainTool] : [])]);
  if (experimental) console.log(`Note: ${experimental}`);
  const fromCommits = all.months > 0 ? ' Time without sessions is filled in from your git commits.' : '';
  if (found.oldestSession) console.log(`The oldest session is from ${found.oldestSession}.${fromCommits}`);
  const canWrite = (status: AiStatus | undefined) =>
    status !== undefined && status.status !== 'not_installed' && status.status !== 'not_signed_in';
  const hasAi = asked.some((ai) => canWrite(statuses.get(ai)));
  const only = writers.size === 1 && (!setup.main || writers.has(setup.main)) ? [...writers.keys()][0] : undefined;
  if (only || writers.size === 0) {
    const provider = only ?? setup.main;
    const ai = provider && statuses.get(provider);
    if (provider && canWrite(ai)) {
      console.log(`Secrets are removed, then your own ${provider.name} reads the text and writes the summaries.`);
    } else {
      const name = provider?.name ?? 'an AI tool';
      const what = !ai || ai.status === 'not_installed' ? 'No AI found' : `${name} is not signed in`;
      console.log(`${what}, so evdnt saves only stats for now, with secrets removed. This takes a few seconds.`);
      console.log(`To get summaries: ${ai?.fix ?? ''} The next evdnt then lets your own ${name} write them.`.replace('  ', ' '));
    }
  } else {
    for (const line of aiLines(writers, statuses, setup)) console.log(line);
  }
  if (!isFirst) console.log('Days that are in your log stay as they are.');

  const choices = days ? [{ days, name: days === 1 ? 'Today' : `The last ${days} days` }] : CHOICES;
  console.log('');
  for (const [i, choice] of choices.entries()) {
    const number = days ? '' : `${i + 1}  `;
    console.log(`  ${number}${choice.name.padEnd(18)} ${estimateText(found.estimate(choice.days), hasAi)}`);
  }
  console.log('\nThe newest days come first, then evdnt goes back in time. You can stop with Ctrl+C at any moment; the next evdnt continues.');

  let history = choices[0]!.days;
  if (!yes) {
    if (!user.isInteractive()) {
      throw new Error(
        'Stopped, because there is no terminal to answer in. Nothing was saved or sent. To start anyway: evdnt --yes',
      );
    }
    const answer = await choose(user, choices);
    if (!answer) {
      console.log('\nStopped. Nothing was saved or sent.');
      process.exitCode = 130;
      return undefined;
    }
    history = answer;
    if (!days && history < HISTORY_DAYS) console.log(`To add the rest later: evdnt --days ${HISTORY_DAYS}`);
  }
  if (isFirst) await saveFolders(found.folders);
  return { history };
}

/** Which AI reads which sessions, and which one writes the reports. */
export function aiLines(
  writers: Map<AiProvider, SessionTool[]>,
  statuses: Map<AiProvider, AiStatus>,
  setup: AiSetup,
): string[] {
  const lines: string[] = [];
  const ready: string[] = [];
  for (const [ai, tools] of writers) {
    const names = tools.map((tool) => TOOL_NAMES[tool]).join(' and ');
    const status = statuses.get(ai)?.status;
    if (status === 'not_installed' || status === 'not_signed_in') {
      const what = status === 'not_installed' ? 'is not installed' : 'is not signed in';
      lines.push(`${ai.name} ${what}, so its sessions are saved without text until then. ${statuses.get(ai)?.fix ?? ''}`.trimEnd());
    } else {
      ready.push(`${names} sessions by ${ai.name}`);
    }
  }
  if (ready.length > 0) {
    lines.unshift(`Secrets are removed, then each tool's own AI reads only its own sessions: ${ready.join(', ')}.`);
  }
  if (setup.main) {
    lines.push(`Reports are written by your main AI, ${setup.main.name}, which gets the entries of all your tools.`);
  } else if (setup.mainMissing) {
    lines.push(setup.mainMissing);
  }
  return lines;
}

async function choose(user: Terminal, choices: { days: number }[]): Promise<number | undefined> {
  const question =
    choices.length > 1
      ? '\nPress Enter for the full year, or type 2 or 3 and press Enter. Ctrl+C stops. '
      : '\nPress Enter to start, or Ctrl+C to stop. ';
  for (;;) {
    const answer = await user.ask(question);
    if (answer === undefined) return undefined;
    if (answer === '' || (choices.length === 1 && /^y(es)?$/i.test(answer))) return choices[0]!.days;
    const choice = /^\d$/.test(answer) ? choices[Number(answer) - 1] : undefined;
    if (choice) return choice.days;
    if (choices.length === 1) return undefined;
  }
}

/** `154 project days, 8 months from commits, about 320 AI calls, about 1 hour 10 minutes` */
export function estimateText({ projectDays, months, aiCalls }: Estimate, hasAi = true): string {
  if (projectDays + months === 0) return 'nothing to add';
  const parts = projectDays > 0 ? [plural(projectDays, 'project day')] : [];
  if (months > 0) parts.push(`${plural(months, 'month')} from commits`);
  if (hasAi) parts.push(`about ${plural(aiCalls, 'AI call')}`, roughTime(aiCalls));
  return parts.join(', ');
}

export function roughTime(aiCalls: number): string {
  const minutes = Math.ceil((aiCalls * SECONDS_PER_CALL) / 60);
  if (minutes <= 1) return 'about a minute';
  if (minutes < 60) return `about ${minutes} minutes`;
  // Nobody needs the exact minute of a run that takes hours.
  const tens = Math.round(minutes / 10) * 10;
  const rest = tens % 60;
  return `about ${plural(Math.floor(tens / 60), 'hour')}${rest > 0 ? ` ${rest} minutes` : ''}`;
}
