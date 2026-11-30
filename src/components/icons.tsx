// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// All UI icons are Lucide (DESIGN.md §9): outlined, 1.5 px stroke, 16 px in panels / 20 px in toolbars.
import {
  MousePointer2, Pentagon, House, Image, Route, Grape, Mountain, Ruler, Undo2, Redo2, Settings, Menu, Maximize, Sprout, Eye, EyeOff,
  Trash2, Copy, Check, ChevronRight, Sun, TreeDeciduous, Crosshair, type LucideIcon,
} from 'lucide-react';

export const ICONS: Record<string, LucideIcon> = {
  select: MousePointer2, zone: Pentagon, building: House, area: Image, path: Route, pathLine: Route, grape: Grape, ground: Mountain,
  measure: Ruler, datum: Crosshair, undo: Undo2, redo: Redo2, gear: Settings, menu: Menu, fit: Maximize, leaf: Sprout, eye: Eye, eyeOff: EyeOff,
  trash: Trash2, copy: Copy, check: Check, chevron: ChevronRight, sun: Sun, tree: TreeDeciduous,
};
export function Icon({ name, size = 20 }: { name: keyof typeof ICONS | string; size?: number }) {
  const C = ICONS[name];
  return C ? <C className="icon" size={size} strokeWidth={1.5} aria-hidden="true" /> : null;
}
