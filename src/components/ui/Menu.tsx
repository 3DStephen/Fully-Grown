// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
/** Menus (project menu, right-click menu): grouped items, shortcuts on the right (DESIGN.md §4). Radix underneath. */
import type { ReactNode } from 'react';
import { ContextMenu, DropdownMenu } from 'radix-ui';
import { cn } from './cn';

export const MENU_CONTENT = 'z-[70] min-w-56 rounded-panel bg-surface p-1 text-[13px] text-fg shadow-pop ring-1 ring-black/5 dark:ring-white/10 origin-[var(--radix-dropdown-menu-content-transform-origin)] motion-safe:animate-[menu-in_.18s_cubic-bezier(.2,.9,.3,1.2)]';
const ITEM = 'flex h-8 cursor-pointer select-none items-center gap-2.5 rounded-ctl px-2 outline-none data-[highlighted]:bg-muted data-[disabled]:pointer-events-none data-[disabled]:opacity-40';

type ItemProps = { children: ReactNode; shortcut?: string; icon?: ReactNode; danger?: boolean; disabled?: boolean; onSelect?: () => void; testId?: string; checked?: boolean };
function Inner({ children, shortcut, icon, checked }: Pick<ItemProps, 'children' | 'shortcut' | 'icon' | 'checked'>) {
  return <>
    <span className="flex w-4 justify-center text-fg-3">{checked === true ? '✓' : icon}</span>
    <span className="flex-1">{children}</span>
    {shortcut && <kbd className="font-mono text-xs text-fg-3">{shortcut}</kbd>}
  </>;
}
export function DItem({ danger, disabled, onSelect, testId, ...p }: ItemProps) {
  return <DropdownMenu.Item className={cn(ITEM, danger && 'text-bad')} disabled={disabled} onSelect={onSelect} data-testid={testId}><Inner {...p} /></DropdownMenu.Item>;
}
export function CItem({ danger, disabled, onSelect, testId, ...p }: ItemProps) {
  return <ContextMenu.Item className={cn(ITEM, danger && 'text-bad')} disabled={disabled} onSelect={onSelect} data-testid={testId}><Inner {...p} /></ContextMenu.Item>;
}
export const DSep = () => <DropdownMenu.Separator className="my-1 h-px bg-line" />;
export const CSep = () => <ContextMenu.Separator className="my-1 h-px bg-line" />;
export const DLabel = ({ children }: { children: ReactNode }) => <DropdownMenu.Label className="px-2 pb-0.5 pt-1.5 text-xs text-fg-3">{children}</DropdownMenu.Label>;
export const CLabel = ({ children }: { children: ReactNode }) => <ContextMenu.Label className="px-2 pb-0.5 pt-1.5 text-xs text-fg-3">{children}</ContextMenu.Label>;
