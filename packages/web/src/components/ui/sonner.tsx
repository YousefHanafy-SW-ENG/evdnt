import { CircleAlert, CircleCheck } from 'lucide-react';
import { Toaster as Sonner } from 'sonner';
import { useIsPhone } from '@/lib/use-phone';

/** Short messages such as “Saved”. Show one with `toast(…)` or `toast.error(…)` from sonner. */
export function Toaster() {
  const isPhone = useIsPhone();
  return (
    <Sonner
      position={isPhone ? 'bottom-center' : 'bottom-right'}
      offset={24}
      mobileOffset={{ left: 18, right: 18, bottom: 92 }}
      icons={{ success: <CircleCheck size={18} strokeWidth={1.75} />, error: <CircleAlert size={18} strokeWidth={1.75} /> }}
      toastOptions={{
        unstyled: true,
        classNames: {
          toast:
            'flex w-full items-center gap-2.5 rounded-xl border bg-popover px-[18px] py-3 text-base font-medium text-popover-foreground shadow-pop',
          title: 'leading-snug',
          content: 'min-w-0 flex-1',
          error: '[&_[data-icon]]:text-destructive',
          actionButton:
            'min-h-11 shrink-0 rounded-[10px] border px-4 -my-1 text-[15px] font-medium hover:bg-accent',
        },
      }}
    />
  );
}
