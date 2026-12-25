/** What `/healthz` of an evdnt server says. */
export const HEALTH_PATH = '/healthz';
export const HEALTH_TEXT = 'evdnt is running';

const LOCAL_NAMES = ['localhost', '127.0.0.1', '[::1]'];
const REQUEST_TIMEOUT_MS = 30_000;
const PAUSE_MS = 3000;

/** The origin of an address typed or pasted by hand, or undefined if it is not one. */
export function toPageUrl(text: string): string | undefined {
  const typed = text.trim();
  const url = URL.parse(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
  if (!url || url.username || url.password) return undefined;
  const isLocal = LOCAL_NAMES.includes(url.hostname);
  if (!isLocal && !url.hostname.includes('.')) return undefined;
  // The password would travel in plain text.
  return url.protocol === 'https:' || isLocal ? url.origin : undefined;
}

export type PageCheck = { status: 'ok' } | { status: 'problem'; text: string; fix: string };
const problem = (text: string, fix: string): PageCheck => ({ status: 'problem', text, fix });

/** Whether an evdnt page is up and keeps out visitors without a password. Waits for a sleeping server. */
export async function checkPage(url: string, { waitMs }: { waitMs: number }): Promise<PageCheck> {
  const deadline = Date.now() + waitMs;
  const get = (path: string) => {
    const ms = Math.max(1000, Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()));
    return fetch(url + path, { redirect: 'manual', signal: AbortSignal.timeout(ms) });
  };
  for (;;) {
    const reply = await get(HEALTH_PATH).catch(() => undefined);
    if (reply?.ok && (await reply.text()) === HEALTH_TEXT) break;
    if (reply && reply.status < 500) {
      return problem(`There is no evdnt page at ${url}.`, 'Copy the address again from the top of the service in Render.');
    }
    if (Date.now() + PAUSE_MS >= deadline) {
      return problem(`${url} does not answer.`, 'Check your internet connection, and that Render says the service is live.');
    }
    await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
  }
  // Reads the log like a stranger would.
  const reply = await get('/api/days').catch(() => undefined);
  if (reply?.status === 401) return { status: 'ok' };
  if (reply?.ok) {
    return problem(`${url} shows your log without a password.`, 'Take it offline now, then set EVDNT_PASSWORD on it.');
  }
  const body = (await reply?.json().catch(() => undefined)) as { error?: { code?: string } } | undefined;
  if (body?.error?.code === 'old_version') {
    return problem(
      `${url} runs an older evdnt than this laptop.`,
      'Update your GitHub repo, then in Render choose Manual Deploy, Deploy latest commit.',
    );
  }
  if (reply?.status === 403) {
    return problem(`${url} is not the address that this page accepts.`, 'Set EVDNT_ADDRESS on the server to this address.');
  }
  return problem(`${url} has a problem.`, 'Look at the logs of the service in Render.');
}
