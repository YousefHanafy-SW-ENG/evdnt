import type {
  DaysReply,
  ErrorCode,
  ErrorReply,
  ItemPatch,
  ItemsReply,
  Project,
  ProjectPatch,
  ProjectsReply,
  ReportPatch,
  ReportPeriod,
  ReportReply,
  SearchReply,
  StatsReply,
  StatusReply,
  WorkItem,
} from '@evdnt/server/types';
import { setAccess } from './access';

/** An answer from the server that is not a success. The message is meant for the user. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ErrorCode | undefined;
  /** Seconds to wait before the next try, if the server said so. */
  readonly retryAfter: number | undefined;

  constructor(status: number, message: string, code?: ErrorCode, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export const isOnThisComputer = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let reply: Response;
  try {
    reply = await fetch(`/api${path}`, init);
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    const fix = isOnThisComputer ? 'Run evdnt in your terminal' : 'Check your internet connection';
    throw new ApiError(0, `evdnt does not answer. ${fix}, then try again.`);
  }
  const body: unknown = await reply.json().catch(() => undefined);
  if (!reply.ok || body === undefined) {
    const { message, code } = (body as ErrorReply | undefined)?.error ?? {};
    if (code === 'not_logged_in') setAccess({ state: 'login' });
    if (code === 'old_version') setAccess({ state: 'old_version', message: message! });
    const retryAfter = Number(reply.headers.get('retry-after')) || undefined;
    throw new ApiError(reply.status, message ?? 'The server sent something unexpected. Try again.', code, retryAfter);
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

export const getItems = (filter: { star?: boolean }, signal?: AbortSignal) =>
  request<ItemsReply>(`/items${filter.star ? '?star=true' : ''}`, { signal });

/** All projects, also the ones that are turned off. */
export async function getProjects(signal?: AbortSignal): Promise<ProjectsReply> {
  const [on, off] = await Promise.all([
    request<ProjectsReply>('/projects', { signal }),
    request<ProjectsReply>('/projects?hidden=true', { signal }),
  ]);
  // One order for both, so that a card stays in its place when it is turned off.
  const projects = [...on.projects, ...off.projects].sort(
    (a, b) => (b.latest?.date ?? '').localeCompare(a.latest?.date ?? '') || a.color - b.color,
  );
  return { month: on.month, projects };
}

export const getStats = (signal?: AbortSignal) => request<StatsReply>('/stats', { signal });

export const search = (text: string, signal?: AbortSignal) =>
  request<SearchReply>(`/search?${new URLSearchParams({ q: text })}`, { signal });

const send = <T>(method: 'PATCH' | 'POST', path: string, body: object) =>
  request<T>(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

export const patchItem = (id: string, changes: ItemPatch) =>
  send<WorkItem>('PATCH', `/items/${encodeURIComponent(id)}`, changes);

export const patchProject = (id: string, changes: ProjectPatch) =>
  send<Project>('PATCH', `/projects/${encodeURIComponent(id)}`, changes);

export function getReport(period: ReportPeriod, date: string | undefined, signal?: AbortSignal) {
  const query = new URLSearchParams({ period, ...(date && { date }) });
  return request<ReportReply>(`/reports?${query}`, { signal });
}

export const generateReport = (period: ReportPeriod, date: string, replaceEdits: boolean) =>
  send<ReportReply>('POST', `/reports/${period}/generate`, { date, replaceEdits });

export const patchReport = (id: string, changes: ReportPatch) =>
  send<ReportReply>('PATCH', `/reports/${encodeURIComponent(id)}`, changes);

export const logIn = (password: string) => send<{ ok: true }>('POST', '/login', { password });

export const logOut = () => send<{ ok: true }>('POST', '/logout', {});
