import { Link } from 'react-router';

interface Option {
  /** `undefined` is the one that shows everything. */
  id: string | undefined;
  name: string;
}

interface FilterLinksProps {
  label: string;
  options: Option[];
  selected: string | undefined;
  /** The address for an option. The choice is kept there, so a refresh and the back button work. */
  to: (id: string | undefined) => string;
}

/** A row of choices, of which one is on. */
export function FilterLinks({ label, options, selected, to }: FilterLinksProps) {
  return (
    <nav
      aria-label={label}
      className="mt-6 inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-accent p-[3px] shadow-none phone:flex phone:flex-nowrap phone:overflow-x-auto"
    >
      {options.map(({ id, name }) => (
        <Link
          key={id ?? 'all'}
          to={to(id)}
          preventScrollReset
          aria-current={id === selected ? 'true' : undefined}
          className="flex min-h-10 items-center justify-center rounded-[9px] px-3.5 text-[15px] font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:-outline-offset-2 aria-[current]:bg-card aria-[current]:text-foreground aria-[current]:shadow-panel phone:min-h-11 phone:flex-[1_0_auto] phone:px-3"
        >
          {name}
        </Link>
      ))}
    </nav>
  );
}
