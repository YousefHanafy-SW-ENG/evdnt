import { useEffect, useState } from 'react';

/**
 * Like `useState`, but this browser remembers the value. `parse` makes a safe value out of whatever
 * was saved, also out of `undefined`.
 */
export function useStoredState<T>(key: string, parse: (saved: unknown) => T) {
  const [value, setValue] = useState(() => {
    try {
      return parse(JSON.parse(localStorage.getItem(key) ?? 'null'));
    } catch {
      return parse(undefined);
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // The browser blocks storage. The value then lasts until the page closes.
    }
  }, [key, value]);
  return [value, setValue] as const;
}
