import { Star } from 'lucide-react';
import { Link } from 'react-router';
import type { TimelineUrl } from './use-timeline-url';

/** Shows only the entries with a star, or all of them again. */
export function StarsFilter({ month, url }: { month: string; url: TimelineUrl }) {
  return (
    <Link
      to={url.urlWith({ month, stars: url.isStarsOnly ? undefined : '1', item: undefined })}
      preventScrollReset
      role="button"
      aria-pressed={url.isStarsOnly}
      className="inline-flex min-h-10 items-center gap-2 rounded-[9px] bg-secondary px-3.5 font-medium whitespace-nowrap transition-[filter] hover:brightness-110"
    >
      <Star size={16} strokeWidth={1.7} className="fill-star-fill text-star-fill" aria-hidden />
      {url.isStarsOnly ? 'Only stars' : 'Stars'}
    </Link>
  );
}
