import { useSyncExternalStore } from 'react';

/** Whether the server lets this browser in. Every reply of the API can change it, see `api.ts`. */
export type Access = { state: 'open' } | { state: 'login' } | { state: 'old_version'; message: string };

let access: Access = { state: 'open' };
const listeners = new Set<() => void>();

export function setAccess(next: Access): void {
  if (next.state === access.state) return;
  access = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useAccess = () => useSyncExternalStore(subscribe, () => access);
