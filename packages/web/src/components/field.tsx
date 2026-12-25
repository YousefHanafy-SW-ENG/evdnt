import type { ReactNode } from 'react';

/** The look of every input. */
export const INPUT =
  'w-full min-h-11 rounded-[10px] border bg-background px-3 py-2.5 text-foreground aria-invalid:border-destructive phone:bg-card';

export function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-[15px] font-semibold text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
