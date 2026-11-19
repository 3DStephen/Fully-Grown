// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import * as Comlink from 'comlink';
import { optimize, type OptInput } from '../lib/optimizer/optimizer';

const api = {
  run(input: OptInput, onProgress: (f: number, message: string) => void) {
    return optimize(input, onProgress);
  },
};
export type OptimizerWorkerApi = typeof api;
Comlink.expose(api);
