import type { ReactNode } from 'react';

/** The title of a screen and the line under it. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <>
      <h1 className="text-[34px] leading-[1.15] font-semibold tracking-[-.02em] phone:text-[28px]">{title}</h1>
      {children && <p className="mt-1.5 text-muted-foreground">{children}</p>}
    </>
  );
}
