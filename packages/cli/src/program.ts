import { REPORT_PERIODS, type ReportPeriod } from '@evdnt/core';
import { Argument, Command, InvalidArgumentError, Option } from 'commander';
import pkg from '../package.json';
import { onlineCommand } from './online';
import { reportCommand } from './report';
import { addEmailCommand, addFolderCommand, doctorCommand } from './setup';
import { runEvdnt } from './run';

function stub(name: string, step: number) {
  return () => {
    console.error(`${name} is not built yet (step ${step} of docs/plan.md).`);
    process.exitCode = 1;
  };
}

function parseDays(value: string): number {
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1) {
    throw new InvalidArgumentError('Use a whole number of days, 1 or more.');
  }
  return days;
}

/** `showExtras` adds the power-user commands and options to the help text. They always work. */
export function createProgram({ showExtras = false } = {}): Command {
  const program = new Command('evdnt');

  program
    .description("Turns each day's AI coding sessions and git commits into a work log.")
    .summary('Catch up since the last run, save, and open the dashboard')
    .usage('[command] [options]')
    .version(pkg.version)
    .helpCommand(false)
    .configureHelp({
      // Plain `evdnt` is a command of its own, so list it with the subcommands.
      visibleCommands: (cmd) =>
        cmd === program
          ? [program, ...program.commands.filter((c) => showExtras || mainCommands.includes(c))]
          : [],
      subcommandTerm: (cmd) => {
        const args = cmd.registeredArguments.map((arg) => (arg.required ? ` <${arg.name()}>` : ` [${arg.name()}]`)).join('');
        return cmd === program ? 'evdnt' : `evdnt ${cmd.name()}${args}`;
      },
    })
    .addOption(
      new Option('--days <n>', 'go over a fixed number of past days again')
        .argParser(parseDays)
        .hideHelp(!showExtras),
    )
    .addOption(new Option('--no-open', 'save and exit, without the dashboard').hideHelp(!showExtras))
    .addOption(
      new Option('--yes', 'start the first run without waiting for Enter').hideHelp(!showExtras),
    )
    .addOption(new Option('--all', 'with --help, also show the extras').hideHelp(!showExtras))
    .action((options: { days?: number; yes?: boolean; open: boolean }) => runEvdnt(options));

  const mainCommands = [
    program
      .command('online')
      .description('Put your log online to open it anywhere (optional)')
      .action(() => onlineCommand()),
    program
      .command('doctor')
      .description('Find what is broken and say how to fix it')
      .action(() => doctorCommand()),
  ];

  program
    .command('folder')
    .description('Add another session folder')
    .argument('<path>', 'session folder, such as ~/.claude-work')
    .argument('<label>', 'account label, such as work')
    .action(addFolderCommand);
  program
    .command('email')
    .description('Add another email you commit with')
    .argument('<address>', 'such as the private noreply address from GitHub')
    .action(addEmailCommand);
  program
    .command('report')
    .description('Print a week, month or year report as markdown')
    .addArgument(new Argument('<period>', 'report period').choices(REPORT_PERIODS))
    .argument('[date]', 'any day in an older period, such as 2026-11-30')
    .action((period: ReportPeriod, date?: string) => reportCommand(period, date));
  program
    .command('export')
    .description('Export all data as JSON')
    .action(stub('evdnt export', 13));
  program
    .command('import')
    .description('Import all data from a JSON export')
    .argument('<file>', 'file made by evdnt export')
    .action(stub('evdnt import', 13));

  if (!showExtras) {
    program.addHelpText('after', '\nMore for power users: evdnt --help --all');
  }

  return program;
}
