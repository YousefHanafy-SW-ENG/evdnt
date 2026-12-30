import * as m from 'motion/react-m';
import type { ReactNode } from 'react';

/** The part that scrolls. The buttons under it always stay in view. */
export function PanelBody({ children }: { children: ReactNode }) {
  return (
    <m.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-10 pt-2 pb-10 phone:px-[18px] phone:pt-2"
    >
      {children}
    </m.div>
  );
}

export function PanelActions({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-wrap gap-2 border-t px-10 py-4 phone:px-[18px] phone:pt-3 phone:pb-[max(24px,env(safe-area-inset-bottom))] phone:*:min-h-[50px] phone:*:flex-1">
      {children}
    </div>
  );
}
