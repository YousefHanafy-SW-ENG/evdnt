import type { ReactNode } from 'react';
import { Logo } from '@/components/logo';
import { ThemeMenu } from '@/components/theme-menu';

interface CenteredPageProps {
  title: string;
  text: string;
  children: ReactNode;
}

/** A page without the menu: the logo, a title and one thing to do. */
export function CenteredPage({ title, text, children }: CenteredPageProps) {
  return (
    <div className="flex min-h-dvh flex-col px-[18px] pt-4 pb-7">
      <header className="flex justify-end">
        <ThemeMenu className="phone:border-border phone:bg-card" />
      </header>
      <main className="flex flex-1 items-center justify-center pb-15">
        <div className="w-full max-w-[400px]">
          <Logo className="h-14 w-[38px]" />
          <h1 className="mt-8 text-[34px] leading-[1.15] font-semibold tracking-[-.02em] phone:text-[28px]">{title}</h1>
          <p className="mt-2 mb-7 text-muted-foreground">{text}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
