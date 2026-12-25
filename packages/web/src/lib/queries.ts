import type { DaysReply, ItemPatch, WorkItem } from '@evdnt/server/types';
import {
  focusManager,
  keepPreviousData,
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { ApiError, getDays, getItem, getStatus, patchItem } from './api';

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

export const useStatus = () =>
  useQuery({ queryKey: ['status'], queryFn: ({ signal }) => getStatus(signal) });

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

/**
 * Changes an entry. The screen shows the change at once; if saving fails, it goes back to what it
 * was. Afterwards the totals and the block strip are read again.
 */
export function useEditItem() {
  const client = useQueryClient();
  const show = (id: string, patch: Partial<WorkItem>) => {
    const change = (item: WorkItem) => (item.id === id ? { ...item, ...patch } : item);
    client.setQueriesData<DaysReply>({ queryKey: ['days'] }, (old) => old && changeItems(old, change));
    client.setQueryData<WorkItem>(['item', id], (old) => old && change(old));
  };
  return useMutation({
    mutationKey: ['edit-item'],
    mutationFn: ({ id, patch }: { id: string; patch: ItemPatch }) => patchItem(id, patch),
    onMutate: async ({ id, patch }) => {
      // An answer that is still on its way would bring the old value back.
      await client.cancelQueries({ queryKey: ['days'] });
      await client.cancelQueries({ queryKey: ['item', id] });
      const before = [
        ...client.getQueriesData({ queryKey: ['days'] }),
        ...client.getQueriesData({ queryKey: ['item', id] }),
      ];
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
  const days = reply.days.map((day) => ({
    ...day,
    items: day.items.map(change).filter((item) => !item.hidden),
  }));
  return { ...reply, days };
}
