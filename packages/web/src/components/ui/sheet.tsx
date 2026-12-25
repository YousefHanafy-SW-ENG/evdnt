import { Dialog as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const Sheet = Primitive.Root;
export const SheetTrigger = Primitive.Trigger;
export const SheetClose = Primitive.Close;
export const SheetTitle = Primitive.Title;

/** A panel that comes up from the bottom of the screen. */
export function SheetContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-20 bg-[rgb(8_10_12/.55)]" />
      <Primitive.Content
        aria-describedby={undefined}
        className={cn(
          'fixed inset-x-0 bottom-0 z-20 rounded-t-[20px] border bg-popover px-3.5 pt-3.5 pb-[max(26px,env(safe-area-inset-bottom))] shadow-panel outline-none',
          className,
        )}
        {...props}
      />
    </Primitive.Portal>
  );
}
