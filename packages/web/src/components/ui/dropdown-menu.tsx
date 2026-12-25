import { Check } from 'lucide-react';
import { DropdownMenu as Primitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const DropdownMenu = Primitive.Root;
export const DropdownMenuTrigger = Primitive.Trigger;
export const DropdownMenuGroup = Primitive.Group;
export const DropdownMenuRadioGroup = Primitive.RadioGroup;

export function DropdownMenuLabel({ className, ...props }: ComponentProps<typeof Primitive.Label>) {
  return (
    <Primitive.Label className={cn('px-3 pt-2 pb-1 text-sm font-semibold text-muted-foreground', className)} {...props} />
  );
}

export function DropdownMenuContent({ className, ...props }: ComponentProps<typeof Primitive.Content>) {
  return (
    <Primitive.Portal>
      <Primitive.Content
        sideOffset={6}
        collisionPadding={10}
        className={cn('z-30 min-w-44 rounded-xl border bg-popover p-1.5 shadow-pop', className)}
        {...props}
      />
    </Primitive.Portal>
  );
}

export function DropdownMenuRadioItem({ className, children, ...props }: ComponentProps<typeof Primitive.RadioItem>) {
  return (
    <Primitive.RadioItem
      className={cn(
        'flex min-h-11 items-center gap-3 rounded-lg px-3 text-[15px] font-medium outline-none data-highlighted:bg-accent [&_svg]:size-[18px] [&_svg]:stroke-[1.75]',
        className,
      )}
      {...props}
    >
      {children}
      {/* Always takes its place, so that the text of all items lines up. */}
      <Primitive.ItemIndicator forceMount className="ml-auto data-[state=unchecked]:invisible">
        <Check aria-hidden />
      </Primitive.ItemIndicator>
    </Primitive.RadioItem>
  );
}
