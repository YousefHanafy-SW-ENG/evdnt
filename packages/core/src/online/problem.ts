import { databaseFile } from '../db/client';

/** What an error of an online database means. `other` is not about reaching it. */
export function onlineProblem(error: unknown): 'token' | 'url' | 'offline' | 'other' {
  const details: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) {
    details.push(e.name, String((e as { code?: unknown }).code));
    // This one repeats the query with its data, which can contain any word.
    if (!e.message.startsWith('Failed query')) details.push(e.message);
  }
  const text = details.join(' ');
  if (/\b40[13]\b|unauthorized|auth|jwt/i.test(text)) return 'token';
  if (/URL_|invalid url/i.test(text)) return 'url';
  const isOffline =
    /timeout|timed out|fetch failed|socket|aborted|ECONN|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|UND_ERR|HTTP status (?:404|429|5\d\d)|\b404\b/i;
  return isOffline.test(text) ? 'offline' : 'other';
}

/** Turns "no internet" and a refused token into a message that says what to do. */
export async function withOnlineHelp<T>(databaseUrl: string | undefined, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const problem = databaseFile(databaseUrl) === undefined ? onlineProblem(error) : 'other';
    if (problem === 'offline') {
      throw new Error(
        'No internet, or the online database does not answer. Nothing is lost: your sessions and commits are still on this laptop. Run evdnt again later.',
        { cause: error },
      );
    }
    if (problem === 'token') {
      throw new Error('The online database refused the token. Nothing is lost. To see how to fix it, run: evdnt doctor', {
        cause: error,
      });
    }
    throw error;
  }
}
