// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Small X / Y reference in the bottom-right of the Plan and 3D views: the plan's own axes as they point on screen
// (so "X" and "Y" in Position boxes can be matched to what you see, also when the plan is turned or the camera orbits).
import { useEffect, useRef } from 'react';

const R = 24;   // arrow length in px
const arrow = (id: string, color: string, label: string) => (
  <g key={id}>
    <line data-ax={id} x1={0} y1={0} x2={R} y2={0} stroke={color} strokeWidth={2.5} strokeLinecap="round" />
    <text data-ax-label={id} x={R + 8} y={4} fontSize={11} fontWeight={700} fill={color} textAnchor="middle">{label}</text>
  </g>
);

function place(svg: SVGSVGElement, id: string, dx: number, dy: number) {
  const line = svg.querySelector(`[data-ax="${id}"]`), label = svg.querySelector(`[data-ax-label="${id}"]`);
  const len = Math.hypot(dx, dy);
  // an axis pointing at the camera shrinks to a dot; keep the label next to the origin then
  const k = len < 1e-6 ? 0 : 1;
  line?.setAttribute('x2', String(dx * R * k)); line?.setAttribute('y2', String(dy * R * k));
  label?.setAttribute('x', String(dx * (R + 9))); label?.setAttribute('y', String(dy * (R + 9) + 4));
  line?.setAttribute('opacity', String(Math.max(0.35, Math.min(1, len * 1.4))));
}

/** Screen direction (unit-ish, y down) of plan +X and +Y. */
export type AxisDirs = { x: [number, number]; y: [number, number] };

/** 2D plan: the axes are fixed apart from the view rotation (clockwise degrees). */
export const planAxisDirs = (rotDeg: number): AxisDirs => {
  const r = (rotDeg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return { x: [c, s], y: [s, -c] };
};

let live: SVGSVGElement | null = null;
/** 3D: called every frame by the camera rig with the axes projected through the camera. */
export function updateAxisGizmo(d: AxisDirs) {
  if (!live) return;
  place(live, 'x', d.x[0], d.x[1]); place(live, 'y', d.y[0], d.y[1]);
}

export function AxisGizmo({ dirs, testId = 'axis-gizmo' }: { dirs?: AxisDirs; testId?: string }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (dirs) { place(el, 'x', dirs.x[0], dirs.x[1]); place(el, 'y', dirs.y[0], dirs.y[1]); return; }
    live = el;
    return () => { if (live === el) live = null; };
  }, [dirs?.x[0], dirs?.x[1], dirs?.y[0], dirs?.y[1], !dirs]);   // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <svg ref={ref} className="axis-gizmo" data-testid={testId} viewBox={`${-R - 14} ${-R - 14} ${2 * R + 28} ${2 * R + 28}`} width={2 * R + 28} height={2 * R + 28}>
      <circle r={R + 12} fill="rgba(255,255,255,.85)" stroke="#d0d0d0" />
      {arrow('x', '#d6336c', 'X')}
      {arrow('y', '#2b8a3e', 'Y')}
      <circle r={2.5} fill="#444" />
    </svg>
  );
}
