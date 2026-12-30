import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SelectFieldProps {
  /** Read by screen readers. The chosen option says enough on the screen. */
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; name: string }[];
  /** Without a background, for a choice that is part of the text, such as the project of an entry. */
  isQuiet?: boolean;
  className?: string;
}

/** The browser's own list, so it works with every keyboard, screen reader and phone. */
export function SelectField({ label, value, onChange, options, isQuiet, className }: SelectFieldProps) {
  return (
    <label className={cn('relative inline-flex items-center', className)}>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          'min-h-10 cursor-pointer appearance-none rounded-[9px] pr-8 pl-3 font-medium transition-[filter] hover:brightness-110',
          isQuiet ? 'bg-transparent text-muted-foreground hover:text-foreground' : 'bg-secondary',
          '[&>option]:bg-background [&>option]:text-foreground',
        )}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.name}
          </option>
        ))}
      </select>
      <ChevronDown
        size={16}
        strokeWidth={1.7}
        aria-hidden
        className="pointer-events-none absolute right-2.5 text-muted-foreground"
      />
    </label>
  );
}
