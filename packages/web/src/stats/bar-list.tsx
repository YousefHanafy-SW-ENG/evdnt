interface Bar {
  name: string;
  items: number;
  /** A CSS color. */
  color?: string;
}

/** Bars made with CSS. The longest is full, and the others are as long as their share of it. */
export function BarList({ title, bars }: { title: string; bars: Bar[] }) {
  if (bars.length === 0) return null;
  const most = Math.max(...bars.map((bar) => bar.items));
  return (
    <section>
      <h2 className="mb-2.5 text-[17px] font-semibold">{title}</h2>
      <ul>
        {bars.map(({ name, items, color = 'var(--ac)' }, i) => (
          <li key={i} className="grid min-h-9 grid-cols-[112px_minmax(0,1fr)_32px] items-center gap-3">
            <span className="min-w-0 break-words">{name}</span>
            <span aria-hidden className="h-2 rounded bg-muted">
              <span className="block h-2 rounded" style={{ width: `${(items / most) * 100}%`, background: color }} />
            </span>
            <span className="text-right text-muted-foreground">
              {items}
              <span className="sr-only"> pieces of work</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
