// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Tooltip } from 'radix-ui';
import { cn } from './cn';

type Variant = 'primary' | 'ghost' | 'outline' | 'danger' | 'soft';
type Size = 'sm' | 'md' | 'icon' | 'iconSm';
const VARIANT: Record<Variant, string> = {
  primary: 'bg-accent text-accent-fg hover:bg-accent-hover font-medium',
  ghost: 'text-fg-2 hover:bg-muted hover:text-fg',
  outline: 'border border-line bg-surface text-fg hover:bg-muted',
  soft: 'bg-muted text-fg hover:bg-line',
  danger: 'text-bad hover:bg-bad-soft',
};
const SIZE: Record<Size, string> = {
  sm: 'h-8 px-2.5 text-[13px] gap-1.5',
  md: 'h-9 px-3.5 text-sm gap-2',
  icon: 'h-10 w-10 justify-center',
  iconSm: 'h-8 w-8 justify-center',
};

export interface BtnProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant; size?: Size;
  /** selected / active state: accent tint, filled icon look */
  active?: boolean;
  /** tooltip text; a shortcut is shown on its right */
  tip?: ReactNode; shortcut?: string; tipSide?: 'top' | 'right' | 'bottom' | 'left';
}

/** The one button (DESIGN.md §9–10): 6 px radius, press scale 0.97, focus ring in the accent. */
export const Btn = forwardRef<HTMLButtonElement, BtnProps>(function Btn(
  { variant = 'ghost', size = 'md', active, tip, shortcut, tipSide = 'top', className, children, ...rest }, ref,
) {
  const b = (
    <button
      ref={ref}
      {...rest}
      aria-pressed={active ?? rest['aria-pressed']}
      className={cn(
        'ui inline-flex shrink-0 select-none items-center rounded-ctl whitespace-nowrap transition-[background-color,color,transform] duration-100 ease-out',
        'active:scale-[.97] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent cursor-pointer',
        VARIANT[variant], SIZE[size], active && 'bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent', className,
      )}
    >{children}</button>
  );
  if (!tip) return b;
  return <Tip content={tip} shortcut={shortcut} side={tipSide}>{b}</Tip>;
});

export function Tip({ content, shortcut, side = 'top', children }: { content: ReactNode; shortcut?: string; side?: 'top' | 'right' | 'bottom' | 'left'; children: ReactNode }) {
  return (
    <Tooltip.Root delayDuration={350}>
      <Tooltip.Trigger asChild>{children}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side={side} sideOffset={8} collisionPadding={8}
          className="z-[80] flex max-w-72 items-center gap-3 rounded-ctl bg-zinc-900 px-2.5 py-1.5 text-[13px] text-zinc-50 shadow-pop dark:bg-zinc-100 dark:text-zinc-900">
          <span>{content}</span>
          {shortcut && <kbd className="font-mono text-xs text-zinc-400 dark:text-zinc-500">{shortcut}</kbd>}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** Segmented control: a pill of options, one selected (the 2D | 3D toggle and friends). */
export function Segmented<T extends string>({ value, options, onChange, label, size = 'md' }: {
  value: T; options: { value: T; label: ReactNode; testId?: string; tip?: string }[]; onChange: (v: T) => void; label: string; size?: 'sm' | 'md';
}) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-[8px] bg-muted p-[3px]">
      {options.map(o => (
        <button key={o.value} role="radio" aria-checked={value === o.value} data-testid={o.testId} title={o.tip}
          onClick={() => onChange(o.value)}
          className={cn('ui cursor-pointer rounded-ctl font-medium transition-[background-color,color,box-shadow] duration-150 active:scale-[.97]',
            size === 'md' ? 'h-[30px] px-4 text-[13px]' : 'h-7 px-3 text-[13px]',
            value === o.value ? 'bg-surface text-fg shadow-float' : 'text-fg-3 hover:text-fg')}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A floating surface: white card, 10 px radius, soft shadow. */
export function Surface({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div {...rest} className={cn('rounded-panel bg-surface shadow-float ring-1 ring-black/[.03] dark:ring-white/[.06]', className)}>{children}</div>;
}

export function Divider({ vertical }: { vertical?: boolean }) {
  return vertical ? <div className="mx-1 h-6 w-px bg-line" /> : <div className="mx-1.5 my-0.5 h-px bg-line" />;
}
