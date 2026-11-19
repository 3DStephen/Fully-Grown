// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useRef, useState } from 'react';
import { formatLength, parseLength } from '../lib/units';
import { DEFAULTS } from '../lib/config';
import { useStore } from '../store';

/**
 * Drag-to-adjust for number boxes: press and drag left/right to change the value (Shift ×10, Alt ×0.1).
 * A press without movement types as usual (the box gets focus with its text selected). While the box has focus,
 * the mouse selects text instead. The whole drag is one undo step and the sun heatmap waits until release.
 */
function useScrub(o: { value: number | undefined; step: number; min?: number; max?: number; disabled?: boolean; onLive: (v: number) => void; onDone: (v: number) => void }) {
  const st = useRef<{ x: number; start: number; v: number; active: boolean; id: number; before: unknown } | null>(null);
  const opts = useRef(o);
  opts.current = o;
  const clamp = (v: number) => Math.min(o.max ?? Infinity, Math.max(o.min ?? -Infinity, v));
  return {
    onPointerDown: (e: React.PointerEvent<HTMLInputElement>) => {
      if (o.disabled || e.button !== 0 || document.activeElement === e.currentTarget || o.value == null) return;
      e.preventDefault(); // don't focus yet: a drag adjusts, a plain click focuses on release
      e.currentTarget.setPointerCapture(e.pointerId);
      st.current = { x: e.clientX, start: o.value, v: o.value, active: false, id: e.pointerId, before: null };
    },
    onPointerMove: (e: React.PointerEvent<HTMLInputElement>) => {
      const d = st.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      if (!d.active) {
        if (Math.abs(dx) < 3) return;
        d.active = true;
        d.before = useStore.getState().project;
        useStore.getState().checkpoint();
        useStore.setState({ scrubbing: true });
      }
      const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
      const steps = Math.round(dx / DEFAULTS.scrubPxPerStep);
      const v = clamp(d.start + steps * opts.current.step * mult);
      if (v !== d.v) { d.v = v; opts.current.onLive(v); }
    },
    onPointerUp: (e: React.PointerEvent<HTMLInputElement>) => {
      const d = st.current;
      st.current = null;
      if (!d) return;
      e.currentTarget.releasePointerCapture(d.id);
      if (d.active) {
        useStore.setState({ scrubbing: false });
        opts.current.onDone(d.v);
        // boxes that edit dialog state (not the project) leave no empty undo step behind
        const s = useStore.getState();
        if (s.project === d.before) useStore.setState({ past: s.past.slice(0, -1) });
      }
      else { e.currentTarget.focus(); e.currentTarget.select(); }
    },
    onPointerCancel: () => { if (st.current?.active) useStore.setState({ scrubbing: false }); st.current = null; },
  };
}

/** Text input for a length in meters, shown as feet/inches. Accepts 12'6", 12.5ft, 12.5. */
/** `fallback`: the value in effect while there is no value of its own (e.g. the ground height for an elevation
 *  override). Dragging starts from it, so a blank box can be drag-adjusted straight away. */
export function LenInput(props: { value: number | undefined; onChange: (m: number) => void; placeholder?: string; min?: number; max?: number; disabled?: boolean; testId?: string; step?: number; fallback?: number }) {
  const { value, onChange, placeholder, min = 0, max, disabled, testId, step = 0.0254 / 2, fallback } = props; // drag step: ½ in per step
  const shown = value == null ? '' : formatLength(value);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const m = parseLength(text);
    if (m == null || m < min) { setText(shown); return; }
    if (value == null || Math.abs(m - value) > 1e-6) onChange(m);
    else setText(shown);
  };
  const scrub = useScrub({ value: value ?? fallback, step, min, max, disabled, onLive: v => { setText(formatLength(v)); onChange(v); }, onDone: () => undefined });
  return (
    <input
      className="len scrub" value={text} placeholder={placeholder} disabled={disabled} data-testid={testId} title="Drag left/right to adjust (Shift = faster, Alt = finer), or click to type"
      {...scrub}
      onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setText(shown); } }}
    />
  );
}

/** Number input that commits on blur / Enter. */
export function NumInput(props: { value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number; disabled?: boolean; testId?: string; digits?: number }) {
  const { value, onChange, step = 1, min, max, disabled, testId, digits = 4 } = props;
  const round = (n: number) => +n.toFixed(digits);
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = parseFloat(text);
    if (!isFinite(n) || (min != null && n < min) || (max != null && n > max)) { setText(String(value)); return; }
    if (n !== value) onChange(n);
  };
  const scrub = useScrub({ value, step, min, max, disabled, onLive: v => { setText(String(round(v))); onChange(round(v)); }, onDone: () => undefined });
  return (
    <input className="len scrub" type="text" inputMode="decimal" value={text} disabled={disabled} data-testid={testId} title="Drag left/right to adjust (Shift = faster, Alt = finer), or click to type"
      {...scrub} onChange={e => setText(e.target.value)} onBlur={commit}
      onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
  );
}

export function Row(props: { label: string; children: React.ReactNode; title?: string }) {
  return <label className="row" title={props.title}><span>{props.label}</span><div>{props.children}</div></label>;
}

/** Folded group of controls (DESIGN.md: essentials first, the rest folded). Remembers being opened, per id. */
const SECTION_KEY = 'landscaping-tool:sections';
function sectionState(): Record<string, boolean> {
  try { return JSON.parse(localStorage.getItem(SECTION_KEY) ?? '{}'); } catch { return {}; }
}
export function Section(props: { id: string; title: string; children: React.ReactNode; defaultOpen?: boolean; badge?: React.ReactNode; testId?: string }) {
  const [open, setOpen] = useState<boolean>(() => {
    const st = sectionState();
    if (st.__all) return true; // test hook: every section open
    return st[props.id] ?? !!props.defaultOpen;
  });
  const toggle = () => {
    const next = !open;
    setOpen(next);
    try { const st = sectionState(); st[props.id] = next; localStorage.setItem(SECTION_KEY, JSON.stringify(st)); } catch { /* storage unavailable */ }
  };
  return (
    <div className={`section ${open ? 'open' : ''}`} data-testid={props.testId}>
      <button type="button" className="section-head" onClick={toggle} aria-expanded={open}>
        <svg className="chev" width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        <span>{props.title}</span>{props.badge}
      </button>
      {open && <div className="section-body">{props.children}</div>}
    </div>
  );
}

/** On/off switch with its label on the left (bigger target than a bare checkbox). */
export function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void; testId?: string; disabled?: boolean; title?: string }) {
  return (
    <label className={`toggle ${props.disabled ? 'disabled' : ''}`} title={props.title}>
      <span>{props.label}</span>
      <input type="checkbox" role="switch" checked={props.checked} disabled={props.disabled} data-testid={props.testId} onChange={e => props.onChange(e.target.checked)} />
      <i aria-hidden="true" />
    </label>
  );
}
