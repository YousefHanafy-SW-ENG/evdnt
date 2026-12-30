import type { ReactNode } from 'react';

/** The look of every input. */
export const INPUT =
  'w-full min-h-10 rounded-[9px] border border-transparent bg-secondary px-3 py-2 text-foreground aria-invalid:border-destructive';

export function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-[13px] font-medium text-muted-foreground">
        {label}
      </label>
      {children}
    </div>
  );
}
