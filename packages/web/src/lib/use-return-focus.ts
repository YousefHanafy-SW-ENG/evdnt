import { useRef } from 'react';

/**
 * For a dialog that is opened from code. Radix only knows how to give the focus back to a trigger
 * button of its own, so this remembers what had the focus before the dialog took it.
 */
export function useReturnFocus() {
  const before = useRef<Element>(null);
  return {
    onOpenAutoFocus: () => {
      before.current = document.activeElement;
    },
    onCloseAutoFocus: (event: Event) => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      const element = before.current;
      if (element instanceof HTMLElement && element.isConnected) element.focus({ preventScroll: true });
    },
  };
}
