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
    <section className="min-w-0 flex-[1_1_260px]">
      <h2 className="mb-3 text-base font-semibold">{title}</h2>
      <ul className="flex flex-col gap-2.5">
        {bars.map(({ name, items, color = 'var(--ac)' }, i) => (
          <li key={i} className="grid grid-cols-[96px_minmax(0,1fr)_28px] items-center gap-3 text-sm">
            <span className="min-w-0 break-words">{name}</span>
            <span aria-hidden className="h-2 rounded-[3px]" style={{ width: `${(items / most) * 100}%`, background: color }} />
            <span className="text-right text-muted-foreground tabular-nums">
              {items}
              <span className="sr-only"> pieces of work</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
