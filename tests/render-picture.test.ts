// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import {
  adjust, aerialShot, applyRepair, blend, buildManifest, buildRepair, buildingText, capturePlan, compilePrompt, crop, depthInMeters, feather, fitDepth, frameSize,
  GENERIC_BUILDING, lightTimes, objectMask, idColor, orbitShots, orientationOf, pictureCost, project, referencesFor, regionMask, repairBox, restoreReport, showcaseDate,
  standingPose, viewOf, visibilityMask, wipe, withLight, withOrientation, composite, RENDER_DEFAULTS,
} from '../src/lib/render';
import type { DepthMap, Looks, PictureLayers, Raster, Shot } from '../src/lib/render';
import { SPECIES_MAP } from '../src/data';
import { sceneBounds } from '../src/lib/scene3d';
import { addPlant, addStructure, lot } from './helpers';

process.env.TZ = 'America/Los_Angeles';
const flat = (w: number, h: number, rgb: [number, number, number]): Raster => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < data.length; i += 4) data.set([...rgb, 255], i); return { width: w, height: h, data }; };
const px = (r: Raster, u: number, v: number) => [...r.data.subarray((v * r.width + u) * 4, (v * r.width + u) * 4 + 3)];
const fill = (r: Raster, u0: number, v0: number, u1: number, v1: number, rgb: [number, number, number]) => { for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++) r.data.set([...rgb, 255], (v * r.width + u) * 4); return r; };
const when = { date: '2026-07-15', minutes: 720 };
const LA = { location: { label: '', lat: 34.05, lon: -118.25 } };

describe('shots', () => {
  it('frames: landscape, portrait and square, sides a multiple of 8', () => {
    expect(frameSize('landscape', 1536)).toEqual({ widthPx: 1536, heightPx: 1024 });
    expect(frameSize('portrait', 1536)).toEqual({ widthPx: 1024, heightPx: 1536 });
    expect(frameSize('square', 1000)).toEqual({ widthPx: 1000, heightPx: 1000 });
  });
  it('an orbit is a ring of cameras at one height and distance, all seeing the whole garden', () => {
    const p = lot(30, 40), b = sceneBounds(p), shots = orbitShots(b, when, { count: 8 });
    expect(shots).toHaveLength(8); expect(new Set(shots.map(s => s.id)).size).toBe(8);
    const dist = shots.map(s => Math.hypot(s.pose.eye.x - b.cx, s.pose.eye.y - b.cy));
    for (const s of shots) {
      expect(s.pose.eye.z).toBeCloseTo(shots[0].pose.eye.z, 6); expect(Math.hypot(s.pose.eye.x - b.cx, s.pose.eye.y - b.cy)).toBeCloseTo(dist[0], 6);
      for (const c of [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 40 }, { x: 0, y: 40 }]) {
        const q = project(s.pose, s.widthPx, s.heightPx, { ...c, z: 0 })!;
        expect(q.u).toBeGreaterThan(0); expect(q.u).toBeLessThan(s.widthPx); expect(q.v).toBeGreaterThan(0); expect(q.v).toBeLessThan(s.heightPx);
      }
    }
    expect(shots[2].pose.yawDeg).toBeCloseTo(180, 6);           // a quarter turn on from the first (which looks toward plan +y)
  });
  it('every from-above shot is offered in the other frame shape, re-fitted to still show everything', () => {
    const p = lot(30, 40), b = sceneBounds(p), land = aerialShot(b, when), port = withOrientation(land, 'portrait', b);
    expect(orientationOf(land)).toBe('landscape'); expect(orientationOf(port)).toBe('portrait'); expect(port.id).not.toBe(land.id);
    expect(port.pose.yawDeg).toBeCloseTo(land.pose.yawDeg, 6); expect(port.pose.pitchDeg).toBeCloseTo(land.pose.pitchDeg, 6);
    for (const c of [{ x: 0, y: 0 }, { x: 30, y: 40 }]) { const q = project(port.pose, port.widthPx, port.heightPx, { ...c, z: 0 })!; expect(q.u).toBeGreaterThan(0); expect(q.u).toBeLessThan(port.widthPx); }
    expect(withOrientation(port, 'portrait', b)).toBe(port);
    const matched: Shot = { ...land, kind: 'matched' };
    expect(withOrientation(matched, 'portrait', b)).toBe(matched);          // a photo keeps its own shape
  });
  it('light settings: an hour after sunrise, solar noon, an hour before sunset', () => {
    const t = lightTimes(LA, '2026-06-21');
    expect(t.morning).toBeGreaterThan(6 * 60 + 30); expect(t.morning).toBeLessThan(7 * 60);          // sunrise about 5:42 PDT
    expect(t.midday).toBeGreaterThan(12 * 60 + 45); expect(t.midday).toBeLessThan(13 * 60);          // solar noon about 12:55 PDT, not 12:00
    expect(t.evening).toBeGreaterThan(18 * 60 + 50); expect(t.evening).toBeLessThan(19 * 60 + 20);   // sunset about 20:08 PDT
    const w = lightTimes(LA, '2026-12-21'); expect(w.evening - w.morning).toBeLessThan(t.evening - t.morning);
    const s = withLight(aerialShot(sceneBounds(lot()), when), 'evening', LA);
    expect(s.id).toMatch(/@evening$/); expect(withLight(s, 'morning', LA).id).toMatch(/[^@]@morning$/); expect(s.when.date).toBe(when.date);
  });
  it('pictures default to the species’ peak harvest month', () => {
    expect(showcaseDate(2026)).toBe('2026-07-15');
    const sp = SPECIES_MAP.reed_avocado, m = Number(showcaseDate(2026, sp).split('-')[1]);
    expect(sp.harvestWindows[0].peakMonths.concat(sp.harvestWindows[0].startMonth)).toContain(m);
  });
  it('capturing off the 3D canvas keeps exactly the shot’s view', () => {
    const shot = { widthPx: 1536, heightPx: 1024, pose: standingPose({ x: 0, y: 0 }, { x: 0, y: 10 }, null) };
    const wide = capturePlan(3000, 1000, shot);                              // canvas wider than the shot: cut the sides
    expect(wide.crop).toEqual({ x: 750, y: 0, w: 1500, h: 1000 }); expect(wide.cameraFovYDeg).toBe(shot.pose.fovYDeg); expect([wide.outW, wide.outH]).toEqual([1500, 1000]);
    const tall = capturePlan(1500, 2000, shot);                              // canvas taller: cut top and bottom, widen the lens
    expect(tall.crop).toEqual({ x: 0, y: 500, w: 1500, h: 1000 });
    const half = (d: number) => Math.tan((d * Math.PI) / 360);
    expect(half(tall.cameraFovYDeg) * (1000 / 2000)).toBeCloseTo(half(shot.pose.fovYDeg), 9);   // the kept strip spans the shot's vertical view
    expect(capturePlan(6000, 4000, shot).outW).toBe(1536);                   // never larger than asked
  });
});

describe('layers: compare and adjust without a new render', () => {
  const W = 8, H = 4;
  const layers = (): PictureLayers => {
    const base = flat(W, H, [100, 100, 100]), raw = flat(W, H, [100, 100, 100]);
    fill(raw, 0, 0, 4, H, [200, 50, 50]);                                    // the service repainted the left half...
    const trust = flat(W, H, [0, 0, 0]); fill(trust, 0, 0, 2, H, [255, 255, 255]);   // ...but the two left columns are trusted
    return { base, raw, trust, final: composite(base, raw, trust) };
  };
  it('the switch shows the service’s own output, the final picture, and what was discarded', () => {
    const l = layers();
    expect(px(viewOf(l, 'raw'), 0, 0)).toEqual([200, 50, 50]); expect(px(viewOf(l, 'final'), 0, 0)).toEqual([100, 100, 100]); expect(px(viewOf(l, 'final'), 3, 0)).toEqual([200, 50, 50]);
    const d = viewOf(l, 'discarded');
    expect(px(d, 0, 0)[0]).toBeGreaterThan(px(d, 3, 0)[0]);                  // discarded pixels light up; kept-as-rendered ones are just dimmed
    expect(px(d, 3, 0)).toEqual(px(d, 3, 0).map(() => px(d, 3, 0)[0]));
    const r = restoreReport(l);
    expect(r.restoredShare).toBeCloseTo(2 / 8); expect(r.changedShare).toBeCloseTo(2 / 8); expect(r.meanDelta).toBeGreaterThan(50);
  });
  it('A/B slider and cross-fade', () => {
    const a = flat(W, H, [0, 0, 0]), b = flat(W, H, [200, 200, 200]), w = wipe(a, b, 0.25);
    expect(px(w, 1, 2)).toEqual([0, 0, 0]); expect(px(w, 2, 2)).toEqual([200, 200, 200]);
    expect(px(blend(a, b, 0.5), 0, 0)).toEqual([100, 100, 100]);
    expect(() => wipe(a, flat(2, 2, [0, 0, 0]), 0.5)).toThrow(/size/);
  });
  it('one object can be brightened or warmed on its own', () => {
    const id = flat(W, H, [0, 0, 0]); fill(id, 4, 0, 8, H, idColor(3));
    const mask = objectMask(id, 3), img = flat(W, H, [100, 100, 100]);
    const out = adjust(img, { exposure: 1 }, mask);
    expect(px(out, 0, 0)).toEqual([100, 100, 100]); expect(px(out, 6, 1)).toEqual([200, 200, 200]);
    const warm = adjust(img, { warmth: 1 }); expect(px(warm, 0, 0)[0]).toBeGreaterThan(100); expect(px(warm, 0, 0)[2]).toBeLessThan(100);
    expect(px(adjust(flat(W, H, [200, 100, 50]), { saturation: 0 }), 0, 0).every((v, _i, a) => Math.abs(v - a[0]) <= 1)).toBe(true);
    expect(pictureCost({ id: 'p', shotId: 's', packetHash: '', createdAt: '', provider: '', model: '', costUsd: 0.08, layerKeys: {}, repairs: [{ at: '', box: { u0: 0, v0: 0, u1: 1, v1: 1 }, note: 'leaves too big', costUsd: 0.02 }] })).toBeCloseTo(0.1);
  });
});

describe('repair by region', () => {
  const W = 640, H = 480;
  it('a box, a freehand loop or an object marks the pixels to redo', () => {
    const box = regionMask({ kind: 'box', box: { u0: 10, v0: 20, u1: 30, v1: 40 } }, W, H);
    expect(px(box, 10, 20)[0]).toBe(255); expect(px(box, 30, 20)[0]).toBe(0); expect(px(box, 9, 20)[0]).toBe(0);
    const tri = regionMask({ kind: 'lasso', points: [{ u: 100, v: 100 }, { u: 200, v: 100 }, { u: 100, v: 200 }] }, W, H);
    expect(px(tri, 120, 120)[0]).toBe(255); expect(px(tri, 190, 190)[0]).toBe(0);
    const id = flat(W, H, [0, 0, 0]); fill(id, 300, 100, 340, 180, idColor(5));
    expect(px(regionMask({ kind: 'object', idIndex: 5 }, W, H, id), 310, 110)[0]).toBe(255);
    expect(() => regionMask({ kind: 'object', idIndex: 5 }, W, H)).toThrow(/ID pass/);
  });
  it('the piece sent out has context around it, sane sides, and stays inside the picture', () => {
    const k = RENDER_DEFAULTS.picture.repair;
    const b = repairBox(regionMask({ kind: 'box', box: { u0: 300, v0: 200, u1: 340, v1: 230 } }, W, H))!;
    expect(b.u1 - b.u0).toBe(k.minSidePx); expect(b.v1 - b.v0).toBe(k.minSidePx); expect(b.u0).toBeLessThanOrEqual(300 - 40 * k.marginFrac); expect(b.u1).toBeGreaterThanOrEqual(340);
    const corner = repairBox(regionMask({ kind: 'box', box: { u0: 0, v0: 0, u1: 20, v1: 20 } }, W, H))!;
    expect(corner.u0).toBe(0); expect(corner.v0).toBe(0);
    const big = repairBox(regionMask({ kind: 'box', box: { u0: 0, v0: 0, u1: W, v1: H } }, W, H))!;
    expect(big).toEqual({ u0: 0, v0: 0, u1: W, v1: H });
    expect(repairBox(flat(W, H, [0, 0, 0]))).toBeNull();
  });
  it('the answer is pasted in softly; everything else, and every trusted pixel, is untouched', () => {
    const base = flat(W, H, [90, 90, 90]), raw = flat(W, H, [120, 120, 120]), trust = flat(W, H, [0, 0, 0]);
    fill(trust, 310, 200, 320, 230, [255, 255, 255]);                         // a strip of the house inside the marked box
    const l: PictureLayers = { base, raw, trust, final: composite(base, raw, trust) };
    const req = buildRepair(l, { kind: 'box', box: { u0: 300, v0: 200, u1: 340, v1: 230 } }, 'leaves are too big')!;
    expect(req.note).toBe('leaves are too big'); expect(req.current.width).toBe(req.box.u1 - req.box.u0); expect(px(req.mask, 300 - req.box.u0, 200 - req.box.v0)[0]).toBe(255);
    const patch = flat(req.current.width, req.current.height, [10, 200, 10]);
    const out = applyRepair(l, req, patch);
    expect(px(out, 330, 215)).toEqual([10, 200, 10]);                         // inside the mark: the patch
    expect(px(out, 315, 215)).toEqual([90, 90, 90]);                          // trusted: still the base
    expect(px(out, 5, 5)).toEqual([120, 120, 120]);                           // far away: as it was
    const seam = px(out, 345, 215)[1]; expect(seam).toBeGreaterThan(120); expect(seam).toBeLessThan(200);   // soft edge just outside
    expect(px(l.final, 330, 215)).toEqual([120, 120, 120]);                   // the old final is not modified
    expect(() => applyRepair(l, req, flat(3, 3, [0, 0, 0]))).toThrow(/patch must be/);
    expect(px(feather(regionMask({ kind: 'box', box: { u0: 0, v0: 0, u1: 10, v1: 10 } }, 40, 40), 8), 12, 5)[0]).toBeGreaterThan(0);
    expect(crop(base, { u0: 1, v0: 2, u1: 5, v1: 4 })).toMatchObject({ width: 4, height: 2 });
  });
});

describe('looks: descriptions and reference photos', () => {
  const scene = () => {
    const p = lot(30, 40), house = addStructure(p, 5, 30, 25, 38), deck = addStructure(p, 10, 26, 20, 30, 0.6);
    const reed = addPlant(p, 'reed_avocado', { x: 10, y: 20 }), fig = addPlant(p, 'white_madeira_fig', { x: 20, y: 18 }, { ignoreRules: true });
    const shot: Shot = { id: 's', label: '', kind: 'standing', widthPx: 640, heightPx: 480, when, pose: standingPose({ x: 15, y: 2 }, { x: 15, y: 20 }, null) };
    return { p, house, deck, reed, fig, m: buildManifest({ project: p, shot, ground: null, baseSource: 'primitive' }) };
  };
  it('a building with nothing said gets the one generic house, word for word, every time', () => {
    const { m, house } = scene(), a = compilePrompt(m).text, b = compilePrompt(m).text;
    expect(a).toContain(GENERIC_BUILDING.text); expect(a).toBe(b);
    expect(buildingText(house, undefined, false)).toEqual({ text: GENERIC_BUILDING.text, generic: true });
    expect(buildingText(house, undefined, true)).toEqual({ text: 'real: keep it as the base image shows it', generic: false });
  });
  it('the owner’s words and photos replace the generic house; a planned deck is added, not kept', () => {
    const { m, house, deck } = scene();
    const looks: Looks = { [house.id]: { description: 'White board-and-batten farmhouse, black metal roof.', photos: [{ blobKey: 'h1', addedAt: '' }] }, [deck.id]: { status: 'planned', description: 'Redwood deck, natural finish' } };
    const t = compilePrompt(m, { looks }).text;
    expect(t).toContain('White board-and-batten farmhouse, black metal roof; see its reference photo for colors and style'); expect(t).not.toContain(GENERIC_BUILDING.text);
    expect(t).toContain('Redwood deck, natural finish; not in the base image yet');
    expect(buildingText(deck, { status: 'planned' }, true).generic).toBe(true);
  });
  it('a photo of an existing tree is that tree; a photo for a new plant is style only', () => {
    const { m, reed, fig, house } = scene();
    const looks: Looks = { [reed.id]: { description: 'kept as a low open vase', photos: [{ blobKey: 'r1', addedAt: '' }, { blobKey: 'r2', addedAt: '' }] }, [fig.id]: { photos: [{ blobKey: 'f1', addedAt: '' }] }, [house.id]: { photos: [{ blobKey: 'h1', addedAt: '' }] } };
    const t = compilePrompt(m, { looks }).text;
    expect(t).toContain('Owner\'s note: kept as a low open vase.'); expect(t).toContain('style only; the sizes above stand'); expect(t).toContain('match that tree');
    const refs = referencesFor(m, looks, 3);
    expect(refs.map(r => r.blobKey).sort()).toEqual(['f1', 'h1', 'r1']);       // one each before anyone gets a second
    expect(refs[refs.length - 1].use).toBe('style-only'); expect(refs.find(r => r.blobKey === 'f1')!.use).toBe('this-exact-tree');
    expect(referencesFor(m, looks, 9).map(r => r.blobKey)).toContain('r2'); expect(referencesFor(m, looks, 0)).toEqual([]);
  });
});

describe('depth for photos', () => {
  const W = 20, H = 10, map = (f: (u: number, v: number) => number): DepthMap => ({ width: W, height: H, data: Float32Array.from({ length: W * H }, (_, i) => f(i % W, Math.floor(i / W))) });
  it('ties a relative estimate to meters and ignores what the plan does not know about', () => {
    const truth = map((u, v) => 3 + v * 2 + u * 0.1);                         // real distances, 3-23 m
    const est = map((u, v) => (1 / truth.data[v * W + u] - 0.01) / 0.7);     // the estimator's own scale and offset
    const rendered = map((u, v) => (u >= 8 && u < 11 && v >= 3 && v < 6 ? 60 : truth.data[v * W + u]));   // a parked car the plan has no idea of: rendered depth is the ground far behind it
    const fit = fitDepth(est, rendered);
    expect(fit.scale).toBeCloseTo(0.7, 2); expect(fit.shift).toBeCloseTo(0.01, 3);
    const m = depthInMeters(est, fit);
    expect(m.data[5 * W + 9]).toBeCloseTo(truth.data[5 * W + 9], 0);         // the car's true distance is recovered
    expect(depthInMeters(map(() => -1), fit).data[0]).toBe(Infinity);        // sky
  });
  it('a planned tree shows in front of the far wall and hides behind the near fence', () => {
    const photo = map(u => (u < 10 ? 4 : 20)), tree = map((u, v) => (v > 2 && v < 8 && u > 6 && u < 14 ? 10 : Infinity));
    const vis = visibilityMask(photo, tree);
    expect(px(vis, 8, 5)[0]).toBe(0); expect(px(vis, 12, 5)[0]).toBe(255); expect(px(vis, 1, 1)[0]).toBe(0);
    expect(px(visibilityMask(map(() => 9.8), tree), 8, 5)[0]).toBe(255);     // within tolerance of the ground it stands on
  });
});
