// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Small line icons (24 × 24, stroke = currentColor). One family so the UI reads as one product.
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const paths: Record<string, React.ReactNode> = {
  select: <path {...P} d="M5 3l14 8-6 2-3 6z" />,
  zone: <path {...P} d="M4 7l6-3 10 4-2 10-9 2-5-6z" strokeDasharray="3 2.5" />,
  building: <><path {...P} d="M3 11l9-7 9 7" /><path {...P} d="M5 10v10h14V10" /><path {...P} d="M10 20v-6h4v6" /></>,
  area: <><path {...P} d="M4 6h16v12H4z" /><path {...P} d="M7 15c2-4 4-4 6 0M12 15c1.5-3 3-3 4.5 0" /></>,
  path: <path {...P} d="M5 21c0-6 4-6 7-9s3-6 7-9" strokeWidth={4} opacity={0.35} />,
  pathLine: <path {...P} d="M5 21c0-6 4-6 7-9s3-6 7-9" />,
  grape: <><path {...P} d="M3 7h18M6 7v12M18 7v12" /><circle cx="10" cy="12" r="1.8" {...P} /><circle cx="14" cy="12" r="1.8" {...P} /><circle cx="12" cy="15.5" r="1.8" {...P} /></>,
  ground: <path {...P} d="M2 18l6-6 4 3 4-6 6 9z" />,
  measure: <><path {...P} d="M3 17L17 3l4 4L7 21z" /><path {...P} d="M7 13l2 2M10 10l2 2M13 7l2 2" /></>,
  undo: <path {...P} d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" />,
  redo: <path {...P} d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" />,
  gear: <><circle cx="12" cy="12" r="3" {...P} /><path {...P} d="M19.4 15a1.6 1.6 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.6 1.6 0 00-1.8-.3 1.6 1.6 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.6 1.6 0 00-1-1.5 1.6 1.6 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.6 1.6 0 00.3-1.8 1.6 1.6 0 00-1.5-1H3a2 2 0 110-4h.1a1.6 1.6 0 001.5-1 1.6 1.6 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.6 1.6 0 001.8.3H9a1.6 1.6 0 001-1.5V3a2 2 0 114 0v.1a1.6 1.6 0 001 1.5 1.6 1.6 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.6 1.6 0 00-.3 1.8V9a1.6 1.6 0 001.5 1H21a2 2 0 110 4h-.1a1.6 1.6 0 00-1.5 1z" /></>,
  menu: <path {...P} d="M4 6h16M4 12h16M4 18h16" />,
  fit: <path {...P} d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />,
  leaf: <><path {...P} d="M5 19C5 10 11 4 20 4c0 9-6 15-15 15z" /><path {...P} d="M5 19l8-8" /></>,
  eye: <><path {...P} d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" {...P} /></>,
  eyeOff: <><path {...P} d="M3 3l18 18M10.6 5.1A10 10 0 0112 5c6 0 10 7 10 7a17 17 0 01-3.2 3.9M6.1 6.1C3.6 7.8 2 12 2 12s4 7 10 7a9.6 9.6 0 004.4-1" /></>,
  trash: <path {...P} d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2" {...P} /><path {...P} d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3" /></>,
  check: <path {...P} d="M5 12l5 5 9-10" />,
  chevron: <path {...P} d="M9 6l6 6-6 6" />,
  sun: <><circle cx="12" cy="12" r="4" {...P} /><path {...P} d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  tree: <><circle cx="12" cy="9" r="6" {...P} /><path {...P} d="M12 15v6" /></>,
};
export function Icon({ name, size = 20 }: { name: keyof typeof paths | string; size?: number }) {
  return <svg className="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">{paths[name] ?? null}</svg>;
}
