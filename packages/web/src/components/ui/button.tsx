import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex min-h-10 items-center justify-center gap-2 rounded-[9px] px-3.5 text-[15px] font-medium whitespace-nowrap transition-[background-color,scale,filter] duration-150 active:scale-[.98] disabled:pointer-events-none disabled:opacity-45 phone:min-h-11 [&_svg]:size-[17px] [&_svg]:shrink-0 [&_svg]:stroke-[1.7]',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:brightness-110',
        outline: 'bg-secondary text-foreground hover:brightness-110',
        ghost: 'bg-transparent text-foreground hover:bg-secondary',
      },
      size: { default: '', icon: 'w-10 px-0 phone:w-11' },
    },
    defaultVariants: { variant: 'outline', size: 'default' },
  },
);

/** `asChild` gives the look of a button to its child, such as a link. */
export function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: ComponentProps<'button'> & VariantProps<typeof buttonVariants> & { asChild?: boolean }) {
  const Component = asChild ? Slot.Root : 'button';
  return (
    <Component
      type={asChild ? undefined : 'button'}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
