import { useLocation, useNavigate, useSearchParams } from 'react-router';

/**
 * What the Timeline shows is written in the address: `/?month=2026-12&project=…&stars=1&item=…`. So a
 * refresh, a link and the back button all lead to the same view, without extra state in React.
 */
export function useTimelineUrl() {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();

  const month = params.get('month') ?? undefined;
  const project = params.get('project') ?? undefined;
  const stars = params.get('stars') ?? undefined;
  const item = params.get('item') ?? undefined;

  /** The address with some parts changed. `undefined` removes a part. */
  const urlWith = (changes: { month?: string; project?: string; stars?: string; item?: string }) => {
    const query = new URLSearchParams();
    for (const [name, value] of Object.entries({ month, project, stars, item, ...changes })) {
      if (value) query.set(name, value);
    }
    return `/${query.size > 0 ? `?${query}` : ''}`;
  };

  const { fromList: isFromList = false } = (location.state ?? {}) as { fromList?: boolean };

  return {
    month,
    project,
    /** Only entries with a star, from the Stars button. */
    isStarsOnly: stars === '1',
    item,
    urlWith,
    /** The open entry was picked in the list, not opened by a link or a search. */
    isFromList,
    /** Leaves the full-screen entry on a phone, like the browser's back button if it came from the list. */
    goBack: () => {
      if (isFromList) navigate(-1);
      else navigate(urlWith({ item: undefined }), { replace: true });
    },
    /** Changes the address without a new step for the back button. */
    replace: (changes: { month?: string; item?: string }) =>
      navigate(urlWith(changes), { replace: true, state: location.state, preventScrollReset: true }),
  };
}

export type TimelineUrl = ReturnType<typeof useTimelineUrl>;
