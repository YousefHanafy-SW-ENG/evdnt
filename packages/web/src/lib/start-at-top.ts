import type { MouseEvent } from 'react';

/** For a link far down a page that opens something new: the reader and the keyboard start at its top. */
export function startAtTop(event: MouseEvent): void {
  // These open another tab or window, and this page stays.
  if (event.metaKey || event.ctrlKey || event.shiftKey) return;
  document.getElementById('content')?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}
