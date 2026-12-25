import * as clack from '@clack/prompts';

/** Ctrl+C at a question. */
export class Stopped extends Error {}

type Check = (value: string) => string | undefined;

/** The questions of `evdnt online`. */
export interface Guide {
  start(title: string): void;
  step(title: string): void;
  say(text: string): void;
  warn(text: string): void;
  /** Hidden while typing. */
  secret(question: string, check?: Check): Promise<string>;
  ask(question: string, options?: { example?: string; initial?: string; check?: Check }): Promise<string>;
  confirm(question: string, initial: boolean): Promise<boolean>;
  enter(question: string): Promise<void>;
  /** Shows that something takes a while. */
  during<T>(text: string, work: (show: (text: string) => void) => Promise<T>): Promise<T>;
  end(text: string): void;
}

function answered<T>(value: T): Exclude<T, symbol> {
  if (clack.isCancel(value)) throw new Stopped();
  return value as Exclude<T, symbol>;
}

export const guide: Guide = {
  start: (title) => clack.intro(title),
  step: (title) => clack.log.step(title),
  say: (text) => clack.log.message(text),
  warn: (text) => clack.log.warn(text),
  secret: async (message, check) =>
    answered(await clack.password({ message, validate: (value) => check?.(value ?? '') })).trim(),
  ask: async (message, { example, initial, check } = {}) =>
    answered(
      await clack.text({ message, placeholder: example, initialValue: initial, validate: (value) => check?.(value ?? '') }),
    ).trim(),
  confirm: async (message, initialValue) => answered(await clack.confirm({ message, initialValue })),
  enter: async (message) => {
    answered(await clack.text({ message, placeholder: 'Press Enter' }));
  },
  async during(text, work) {
    const spinner = clack.spinner();
    spinner.start(text);
    try {
      const result = await work((next) => spinner.message(next));
      spinner.stop(text);
      return result;
    } catch (error) {
      spinner.error(text);
      throw error;
    }
  },
  end: (text) => clack.outro(text),
};
