import { Dialog as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { useReturnFocus } from '@/lib/use-return-focus';
import { cn } from '@/lib/utils';

export const Dialog = Primitive.Root;
export const DialogTitle = Primitive.Title;

/** A window over the page. The keyboard stays inside it, and Escape closes it. */
export function DialogContent({
  className,
  onOpenAutoFocus,
  onCloseAutoFocus,
  ...props
}: ComponentProps<typeof Primitive.Content>) {
  const focus = useReturnFocus();
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-[rgb(8_10_12/.55)]" />
      <Primitive.Content
        aria-describedby={undefined}
        className={cn(
          'fixed top-[12vh] left-1/2 z-40 w-[calc(100%-32px)] max-w-[580px] -translate-x-1/2 rounded-2xl border bg-popover shadow-pop outline-none',
          className,
        )}
        onOpenAutoFocus={(event) => {
          onOpenAutoFocus?.(event);
          focus.onOpenAutoFocus();
        }}
        onCloseAutoFocus={(event) => {
          onCloseAutoFocus?.(event);
          focus.onCloseAutoFocus(event);
        }}
        {...props}
      />
    </Primitive.Portal>
  );
}
