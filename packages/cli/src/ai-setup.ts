import {
  answerDefaultFolder,
  createAiSetup,
  detectedTools,
  findMainAi,
  isFirstRun,
  MAIN_AI_MISSING,
  readConfig,
  setMainAi,
  shortenHome,
  TOOL_NAMES,
  unlistedDefaultFolders,
  type AiProviderId,
  type AiSetup,
} from '@evdnt/core';
import type { Terminal } from './first-run';

/**
 * Finds which AI writes what. With a log, it first offers the default folders of tools that are not
 * in the user's own list. With several installed tools and no main AI yet, it asks once which one is
 * the main AI and saves the answer. Without a terminal, nothing is added or chosen.
 */
export async function prepareAi(user: Terminal, { offerFolders = true } = {}): Promise<AiSetup> {
  if (offerFolders && !(await isFirstRun())) await offerDefaultFolders(user);
  const config = await readConfig();
  const choice = await findMainAi(await detectedTools(config), config);
  if (choice.kind !== 'ask') return createAiSetup(choice.id);
  if (!user.isInteractive()) return createAiSetup(undefined, MAIN_AI_MISSING);
  const id = await askMainAi(user, choice.options);
  if (!id) return createAiSetup(undefined, 'No main AI was chosen in this run.');
  await setMainAi(id);
  return createAiSetup(id);
}

async function offerDefaultFolders(user: Terminal): Promise<void> {
  for (const folder of await unlistedDefaultFolders()) {
    const where = `${TOOL_NAMES[folder.tool]} sessions are in ${shortenHome(folder.path)}, which your config.json does not list.`;
    if (!user.isInteractive()) {
      console.error(`! ${where} To add them, run evdnt in a terminal.`);
      continue;
    }
    console.log(where);
    const answer = await user.ask('Add them to your log? Press Enter for yes, or type n and press Enter. ');
    // Ctrl+C is no answer, so the question comes again next time.
    if (answer === undefined) continue;
    const isWanted = !/^n(o)?$/i.test(answer);
    await answerDefaultFolder(folder, isWanted);
    console.log(isWanted ? 'Added.' : 'evdnt will not ask about this folder again.');
  }
}

async function askMainAi(user: Terminal, options: AiProviderId[]): Promise<AiProviderId | undefined> {
  console.log('You use several AI tools. Each one writes the entries of its own sessions, and no text of one tool goes to another.');
  console.log('Reports, months written from commits and days with only commits need one main AI. To write reports, it gets the entries of all your tools.');
  for (const [i, id] of options.entries()) console.log(`  ${i + 1}  ${TOOL_NAMES[id]}`);
  for (;;) {
    const answer = await user.ask(`Which is the main AI? Press Enter for ${TOOL_NAMES[options[0]!]}, or type a number and press Enter. `);
    if (answer === undefined) return undefined;
    if (answer === '') return options[0];
    const id = /^\d$/.test(answer) ? options[Number(answer) - 1] : undefined;
    if (id) {
      console.log(`${TOOL_NAMES[id]} is the main AI. To change it, edit "ai" in ~/.evdnt/config.json.`);
      return id;
    }
  }
}
