// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Pin, PinOff, X } from 'lucide-react';
import { selectFromList, setPanel, useStore } from '../store';
import { Properties } from './Properties';
import { OptimizerPanel } from './OptimizerPanel';
import { ViewPanel } from './ViewPanel';
import { SunPanel } from './SunPanel';
import { Btn } from './ui/Button';

const TITLES = { sun: 'Sun', optimizer: 'Arrange', layers: 'Layers' } as const;

/** Is the right-hand panel showing? Details opens on selection and closes on deselect unless pinned (DESIGN.md §4). */
export function useDockOpen() {
  return useStore(s => s.panel !== 'properties' || s.inspector === 'pinned' || (s.inspector === 'auto' && s.selection.length > 0));
}

/** The one floating panel on the right: Details (the inspector), or the Sun / Arrange / Layers lens. */
export function Dock() {
  const panel = useStore(s => s.panel);
  const selection = useStore(s => s.selection);
  const inspector = useStore(s => s.inspector);
  const open = useDockOpen();
  // a new selection on the plan brings Details up, except a click in the Layers list (finding things there)
  const prev = useRef(selection);
  useEffect(() => {
    if (selection !== prev.current && selection.length && panel !== 'properties' && !selectFromList.now) setPanel('properties');
    selectFromList.now = false;
    prev.current = selection;
  }, [selection, panel]);

  const close = () => {
    if (panel !== 'properties') setPanel('properties');
    else useStore.setState({ inspector: 'closed' });
  };
  const pinned = inspector === 'pinned';
  return (
    <AnimatePresence>
      {open && (
        <motion.aside key="dock" aria-label={panel === 'properties' ? 'Details' : TITLES[panel]}
          initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }}
          transition={{ type: 'spring', stiffness: 400, damping: 30 }}
          className="dock pointer-events-auto flex max-h-full w-[340px] flex-col overflow-hidden rounded-panel bg-surface shadow-pop ring-1 ring-black/[.03] dark:ring-white/[.06] max-md:w-full max-md:max-h-[55vh] max-md:rounded-b-none"
          data-testid="dock">
          <div className="flex h-12 shrink-0 items-center justify-between gap-2 pl-4 pr-1.5">
            <span className="text-base font-semibold">{panel === 'properties' ? (selection.length ? 'Details' : 'Your garden') : TITLES[panel]}</span>
            <div className="flex items-center">
              {panel === 'properties' && (
                <Btn size="iconSm" active={pinned} tip={pinned ? 'Unpin: close when nothing is selected' : 'Pin open'} aria-label={pinned ? 'Unpin' : 'Pin open'} data-testid="dock-pin"
                  onClick={() => useStore.setState({ inspector: pinned ? 'auto' : 'pinned' })}>{pinned ? <PinOff size={16} strokeWidth={1.5} /> : <Pin size={16} strokeWidth={1.5} />}</Btn>
              )}
              <Btn size="iconSm" tip="Close" shortcut="Esc" aria-label="Close panel" data-testid="dock-close" onClick={close}><X size={16} strokeWidth={1.5} /></Btn>
            </div>
          </div>
          <div className="panel-scroll min-h-0 flex-1 overflow-y-auto">
            {panel === 'optimizer' ? <OptimizerPanel /> : panel === 'layers' ? <ViewPanel /> : panel === 'sun' ? <SunPanel /> : <Properties />}
          </div>
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
