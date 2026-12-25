import { redact } from '../redact/index';

/** Database errors repeat the whole query, with its data; the cause has the short reason. */
export function reasonOf(error: unknown): string {
  const { cause } = error as { cause?: unknown };
  return oneLine(cause instanceof Error ? cause.message : String((error as Error).message ?? error));
}

export function oneLine(text: string): string {
  const line = redact(text).text.replace(/\s+/g, ' ').trim();
  return line.length > 300 ? `${line.slice(0, 300)}…` : line;
}
