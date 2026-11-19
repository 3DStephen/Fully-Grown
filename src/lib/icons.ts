// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Hand-authored species icons (SPEC §7.2). Keys match `icon` in species.json.
import type { Species } from '../types';

const modules = import.meta.glob('../assets/icons/*.svg', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
export const ICONS: Record<string, string> = Object.fromEntries(
  Object.entries(modules).map(([path, url]) => [path.split('/').pop()!.replace('.svg', ''), url]),
);

/** Generic fruit for user-defined plants, tinted with the plant's color. */
export function genericFruitIcon(color: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
<path d="M24 13V5" stroke="#6B4A2A" stroke-width="2.6" stroke-linecap="round"/>
<path d="M25 9c5-5 11-4.5 14-1.5-4 4-10 4.5-14 1.5z" fill="#5E9C3A"/>
<circle cx="24" cy="28.5" r="16" fill="${color}"/>
<circle cx="24" cy="28.5" r="16" fill="#000" opacity=".12"/>
<circle cx="24" cy="27" r="14.5" fill="${color}"/>
<ellipse cx="18" cy="21.5" rx="4.5" ry="3" fill="#fff" opacity=".45" transform="rotate(-30 18 21.5)"/>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/** Icon URL for a species (built-in icon, or the tinted generic icon for user-defined plants). */
export const speciesIcon = (sp: Species) => ICONS[sp.icon] ?? genericFruitIcon(sp.color);
