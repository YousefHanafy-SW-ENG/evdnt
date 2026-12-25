import type {
  DaysReply,
  ErrorReply,
  ItemPatch,
  StatusReply,
  WorkItem,
} from '@evdnt/server/types';

/** An answer from the server that is not a success. The message is meant for the user. */
export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`/api${path}`, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError(0, 'evdnt does not answer. Run evdnt in your terminal, then try again.');
  }
  const body: unknown = await reply.json().catch(() => undefined);
  if (!reply.ok || body === undefined) {
    const message = (body as ErrorReply | undefined)?.error?.message;
    throw new ApiError(reply.status, message ?? 'The server sent something unexpected. Try again.');
  }
  return body as T;
}

export function getDays(filter: { month?: string; project?: string }, signal?: AbortSignal) {
  const query = new URLSearchParams();
  if (filter.month) query.set('month', filter.month);
  if (filter.project) query.set('project', filter.project);
  return request<DaysReply>(`/days?${query}`, { signal });
}

export const getItem = (id: string, signal?: AbortSignal) =>
  request<WorkItem>(`/items/${encodeURIComponent(id)}`, { signal });

export const getStatus = (signal?: AbortSignal) => request<StatusReply>('/status', { signal });

export const patchItem = (id: string, patch: ItemPatch) =>
  request<WorkItem>(`/items/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(patch),
  });
