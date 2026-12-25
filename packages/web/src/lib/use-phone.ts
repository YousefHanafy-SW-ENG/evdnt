import { useSyncExternalStore } from 'react';

const QUERY = '(width <= 820px)';

function subscribe(onChange: () => void) {
  const list = matchMedia(QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

/** Whether the phone layout is on. Only for what CSS cannot do; use `phone:` classes for the rest. */
export const useIsPhone = () => useSyncExternalStore(subscribe, () => matchMedia(QUERY).matches);
