// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { useStore } from '../store';

/** Mute a warning type for every tree of a species (undoable). */
export function muteWarning(speciesId: string, warningId: string) {
  useStore.getState().update(p => {
    p.mutedWarnings ??= [];
    if (!p.mutedWarnings.some(m => m.speciesId === speciesId && m.warningId === warningId)) p.mutedWarnings.push({ speciesId, warningId });
  });
}
export function unmuteWarning(speciesId: string, warningId: string) {
  useStore.getState().update(p => {
    p.mutedWarnings = (p.mutedWarnings ?? []).filter(m => !(m.speciesId === speciesId && m.warningId === warningId));
  });
}
