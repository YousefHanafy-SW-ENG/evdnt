import { useEffect } from 'react';

/** The name in the browser tab. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} · evdnt`;
  }, [title]);
}
