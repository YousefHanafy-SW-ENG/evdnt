import type { DaysReply, ItemPatch, ItemsReply, ProjectPatch, ProjectsReply, ReportPatch, ReportPeriod, ReportReply, WorkItem } from '@evdnt/server/types';
import {
  focusManager,
  keepPreviousData,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import {
  ApiError,
  generateReport,
  getDays,
  getItem,
  getItems,
  getProjects,
  getReport,
  getStats,
  getStatus,
  patchItem,
  patchProject,
  patchReport,
  search,
} from './api';

/** Everything the server sent is kept here, by key, and read again when it may be old. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        refetchOnWindowFocus: 'always',
        // A clear answer such as "not found" stays the same. Only a lost connection is worth a retry.
        retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status >= 400),
        retryDelay: 500,
        networkMode: 'always',
      },
      mutations: { networkMode: 'always' },
    },
  });
}

/**
 * By default, only switching browser tabs counts as focus. Coming back from the terminal has to
 * count too, because that is where evdnt just saved new work.
 */
export function watchWindowFocus(): void {
  focusManager.setEventListener((onFocus) => {
    const listener = () => {
      if (document.visibilityState === 'visible') onFocus();
    };
    addEventListener('focus', listener);
    document.addEventListener('visibilitychange', listener);
    return () => {
      removeEventListener('focus', listener);
      document.removeEventListener('visibilitychange', listener);
    };
  });
}

/** Asks again every few seconds while evdnt is adding older months. */
export const useStatus = () =>
  useQuery({
    queryKey: ['status'],
    queryFn: ({ signal }) => getStatus(signal),
    refetchInterval: ({ state }) => (state.data?.isAddingOlder ? 4000 : false),
  });

/** False when the server does not answer, because then evdnt was stopped. */
export function useIsAddingOlder(): boolean {
  const { data, isError } = useStatus();
  return data?.isAddingOlder === true && !isError;
}

/** Shows older work as soon as evdnt has added it. Used once, around every screen. */
export function useRefreshWhileAdding(): void {
  const client = useQueryClient();
  const { data } = useStatus();
  const before = useRef(data);
  useEffect(() => {
    const old = before.current;
    before.current = data;
    if (!old || !data || !(old.isAddingOlder || data.isAddingOlder)) return;
    if (old.revision === data.revision && old.isAddingOlder === data.isAddingOlder) return;
    // An edit on its way reads everything again by itself. Now it would flash the old value.
    if (client.isMutating({ mutationKey: ['edit-item'] }) > 0) return;
    void client.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'status' });
  }, [client, data]);
}

/** While another month loads, the last one stays on the screen. */
export const useDays = (filter: { month?: string; project?: string }) =>
  useQuery({
    queryKey: ['days', filter],
    queryFn: ({ signal }) => getDays(filter, signal),
    placeholderData: keepPreviousData,
  });

/** One entry by itself, for a link to an entry that is not in the list. */
export const useItem = (id: string, enabled: boolean) =>
  useQuery({ queryKey: ['item', id], queryFn: ({ signal }) => getItem(id, signal), enabled });

/** Every listed entry, or only the star stories. */
export const useItems = (filter: { star?: boolean } = {}) =>
  useQuery({ queryKey: ['items', filter], queryFn: ({ signal }) => getItems(filter, signal) });

export const useProjects = () =>
  useQuery({ queryKey: ['projects'], queryFn: ({ signal }) => getProjects(signal) });

/** The year is the newest with work, unless one is asked for. The last year stays while another loads. */
export const useStats = (year?: string) =>
  useQuery({ queryKey: ['stats', year], queryFn: ({ signal }) => getStats(year, signal), placeholderData: keepPreviousData });

/** While the next letters are looked up, the last results stay. `isPlaceholderData` tells which it is. */
export const useSearch = (text: string) =>
  useQuery({
    queryKey: ['search', text],
    queryFn: ({ signal }) => search(text, signal),
    enabled: text !== '',
    placeholderData: keepPreviousData,
  });

/** Asks again every moment while the server is writing the report. */
export const useReport = (period: ReportPeriod, date: string | undefined) =>
  useQuery({
    queryKey: ['report', period, date],
    queryFn: ({ signal }) => getReport(period, date, signal),
    refetchInterval: ({ state }) => (state.data?.writing.state === 'running' ? 1500 : false),
  });

/** Both changes of a report answer with the whole report, so it can be shown without asking again. */
function useReportChange<T>(change: (input: T) => Promise<ReportReply>) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: change,
    onSuccess: async (reply) => {
      await client.cancelQueries({ queryKey: ['report', reply.period] });
      // The same report can be here under several addresses, such as with and without its date.
      client.setQueriesData<ReportReply>({ queryKey: ['report', reply.period] }, (old) =>
        old?.start === reply.start ? reply : old,
      );
    },
  });
}

export const useGenerateReport = () =>
  useReportChange((input: { period: ReportPeriod; date: string; replaceEdits: boolean }) =>
    generateReport(input.period, input.date, input.replaceEdits),
  );

export const useEditReport = () =>
  useReportChange(({ id, patch }: { id: string; patch: ReportPatch }) => patchReport(id, patch));

/** Changes a project. Turning it on or off changes every screen, so all of them are read again. */
export function useEditProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ProjectPatch }) => patchProject(id, patch),
    onSuccess: async (saved, { patch }) => {
      // A list that is still on its way would show the old state again.
      await client.cancelQueries({ queryKey: ['projects'] });
      client.setQueryData<ProjectsReply>(
        ['projects'],
        (old) =>
          old && {
            ...old,
            projects: old.projects.map((p) => (p.id === saved.id ? saved : p)),
          },
      );
      // Kept answers of other screens would flash the hidden entries once more.
      if (patch.hidden) for (const key of ['days', 'items', 'stats', 'search', 'report']) client.removeQueries({ queryKey: [key] });
      void client.invalidateQueries();
    },
  });
}

/**
 * Changes an entry. The screen shows the change at once; if saving fails, it goes back to what it
 * was. Afterwards the totals and the block strip are read again.
 */
export function useEditItem() {
  const client = useQueryClient();
  const show = (id: string, patch: Partial<WorkItem>) => {
    const change = (item: WorkItem) => (item.id === id ? { ...item, ...patch } : item);
    client.setQueriesData<DaysReply>({ queryKey: ['days'] }, (old) => old && changeItems(old, change));
    client.setQueriesData<ItemsReply>(
      { queryKey: ['items'] },
      (old) => old && { items: old.items.map(change).filter((item) => !item.hidden) },
    );
    client.setQueryData<WorkItem>(['item', id], (old) => old && change(old));
  };
  return useMutation({
    mutationKey: ['edit-item'],
    mutationFn: ({ id, patch }: { id: string; patch: ItemPatch }) => patchItem(id, patch),
    onMutate: async ({ id, patch }) => {
      // An answer that is still on its way would bring the old value back.
      const keys = [['days'], ['items'], ['item', id]];
      await Promise.all(keys.map((queryKey) => client.cancelQueries({ queryKey })));
      const before = keys.flatMap((queryKey) => client.getQueriesData({ queryKey }));
      show(id, patch);
      return { before };
    },
    onError: (_error, _change, context) => {
      context?.before.forEach(([key, data]) => client.setQueryData(key, data));
    },
    // With several changes at once, only the last one decides what is shown and reads all again.
    onSuccess: (saved) => {
      // The server can have removed private details from the text.
      if (client.isMutating({ mutationKey: ['edit-item'] }) === 1) show(saved.id, saved);
    },
    onSettled: () => {
      // Not awaited, so that “Saved” or “Not saved” does not wait for it.
      if (client.isMutating({ mutationKey: ['edit-item'] }) === 1) void client.invalidateQueries();
    },
  });
}

function changeItems(reply: DaysReply, change: (item: WorkItem) => WorkItem): DaysReply {
  const changeAll = (items: WorkItem[]) => items.map(change).filter((item) => !item.hidden);
  return {
    ...reply,
    days: reply.days.map((day) => ({ ...day, items: changeAll(day.items) })),
    fromCommits: changeAll(reply.fromCommits),
  };
}
