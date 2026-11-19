// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { describe, expect, it } from 'vitest';
import { SPECIES_MAP } from '../src/data';
import { newArea, newWalkPath } from '../src/lib/factory';
import { compilePrompt, buildManifest, buildTrustRaster, composite, describePlant, idColor, idIndexMap, inWindow, keptPixelDrift, lookAt, lower, mockProvider, packetHash, pixelClasses, refineWithIdPass, renderShot, repaintMask, seasonFor, sizeClass, standingPose, trustFor, visualFor, BUILTIN_VISUALS, fitLongSide } from '../src/lib/render';
import type { GuidePasses, Raster, RenderPacket, Shot } from '../src/lib/render';
import { addPlant, addStructure, lot, rectPath } from './helpers';

process.env.TZ = 'America/Los_Angeles';   // shot times are local clock time, like the Sun tab's scrubber

const W = 64, H = 48;
const shotAt = (date = '2025-08-15', minutes = 12 * 60): Shot => ({
  id: 'shot1', label: 'From the patio', kind: 'standing', widthPx: W, heightPx: H, when: { date, minutes },
  pose: standingPose({ x: 15, y: 2 }, { x: 15, y: 20 }, null),
});
/** A yard: house at the far end, a lawn, a gravel path, a Reed avocado and a fig in view, an orange behind the camera. */
function yard() {
  const p = lot(30, 40);
  p.settings.location.label = '123 Secret Street';
  const house = addStructure(p, 5, 30, 25, 38);
  const lawn = newArea(p, rectPath(8, 8, 22, 16), 'lawn'); p.areas.push(lawn);
  const path = newWalkPath(p, { closed: false, anchors: [{ x: 15, y: 4 }, { x: 15, y: 28 }].map(q => ({ p: q, smooth: false })) }, 'gravel', 1); p.paths.push(path);
  const reed = addPlant(p, 'reed_avocado', { x: 10, y: 20 });
  const fig = addPlant(p, 'white_madeira_fig', { x: 20, y: 18 }, { ignoreRules: true });
  const behind = addPlant(p, 'cara_cara_orange', { x: 15, y: -8 });
  return { p, house, lawn, path, reed, fig, behind };
}
const blank = (rgb: [number, number, number]): Raster => {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = rgb[0]; data[i + 1] = rgb[1]; data[i + 2] = rgb[2]; data[i + 3] = 255; }
  return { width: W, height: H, data };
};
const paint = (r: Raster, u0: number, v0: number, u1: number, v1: number, rgb: [number, number, number]) => {
  for (let v = v0; v < v1; v++) for (let u = u0; u < u1; u++) r.data.set([...rgb, 255], (v * r.width + u) * 4);
};

describe('season and size', () => {
  it('harvest windows wrap the new year', () => {
    expect(inWindow(1, 11, 4)).toBe(true); expect(inWindow(6, 11, 4)).toBe(false); expect(inWindow(8, 6, 10)).toBe(true);
  });
  it('what a plant is doing in a month', () => {
    const v = (id: string) => BUILTIN_VISUALS[id], sp = (id: string) => SPECIES_MAP[id];
    expect(seasonFor(sp('reed_avocado'), v('reed_avocado'), 8).fruit).toBe('ripe');
    expect(seasonFor(sp('reed_avocado'), v('reed_avocado'), 1).fruit).toBe('unripe');       // next year's crop hangs all winter
    const feb = seasonFor(sp('flora_gold_apricot'), v('flora_gold_apricot'), 2);
    expect(feb).toMatchObject({ leafOn: false, flowering: true, fruit: 'none' });           // blossom on bare wood
    expect(seasonFor(sp('white_madeira_fig'), v('white_madeira_fig'), 7)).toMatchObject({ fruit: 'ripe', fruitLabel: 'breba' });
    expect(seasonFor(sp('fuerte_avocado'), v('fuerte_avocado'), 1).fruit).toBe('ripe');     // Nov-Apr window
    expect(seasonFor(sp('flora_gold_apricot'), undefined, 4).fruit).toBe('unripe');         // no visual entry: shortly before harvest
    expect(seasonFor(sp('flora_gold_apricot'), undefined, 10).fruit).toBe('none');
  });
  it('every built-in species has a look, and it is marked as an unreviewed draft', () => {
    for (const id of Object.keys(SPECIES_MAP)) if (!id.startsWith('custom_')) expect(BUILTIN_VISUALS[id], id).toBeTruthy();
    for (const v of Object.values(BUILTIN_VISUALS)) expect(v.estimates).toEqual(['*']);
  });
  it('size class: natural, kept small, pruned hard, oversized', () => {
    const reed = SPECIES_MAP.reed_avocado;                    // natural spread 4.57-7.62 m, kept as small as 1.83 m
    expect(sizeClass(reed, 5)).toBe('natural'); expect(sizeClass(reed, 3.05)).toBe('maintained');
    expect(sizeClass(reed, 1.5)).toBe('hardPruned'); expect(sizeClass(reed, 9)).toBe('oversized');
  });
  it('a tree kept small is described as a mature tree, with leaf scale and the season', () => {
    const sp = SPECIES_MAP.reed_avocado, visual = visualFor(sp);
    const text = describePlant({ label: 'Reed', sp, visual, canopyDiameterM: 3.05, heightM: 3.8, sizeClass: 'maintained', season: seasonFor(sp, visual, 12), existing: false });
    expect(text).toContain("Persea americana 'Reed'"); expect(text).toContain('3.0 m (10 ft)');
    expect(text).toContain('Not a sapling'); expect(text).not.toMatch(/15 ft|25 ft/);   // the natural range is never quoted expect(text).toMatch(/about \d+ leaf-lengths across/);
    expect(text).toContain('Unripe fruit only'); expect(text).toContain('No flowers.');
    const custom = { ...sp, id: 'custom_x', displayName: 'Mystery Tree', habit: undefined };
    expect(describePlant({ label: 'M', sp: custom, visual: visualFor(custom), canopyDiameterM: 5, heightM: 6, sizeClass: 'natural', season: seasonFor(custom, undefined, 12), existing: true })).toContain('already on site');
  });
});

describe('manifest', () => {
  it('lists what is in the frame, with stable ID indexes, and never the address', () => {
    const { p, house, lawn, path, reed, fig, behind } = yard();
    const m = buildManifest({ project: p, shot: shotAt(), ground: null, baseSource: 'primitive' });
    const ids = idIndexMap(p);
    expect(m.plants.map(x => x.id).sort()).toEqual([reed.id, fig.id].sort());              // the orange is behind the camera
    expect(m.plants.find(x => x.id === behind.id)).toBeUndefined();
    expect(m.structures[0]).toMatchObject({ id: house.id, idIndex: ids.get(house.id) });
    expect(m.surfaces.map(s => s.id)).toEqual([lawn.id, path.id]);
    expect(m.surfaces[1].material).toContain('gravel');
    const r = m.plants.find(x => x.id === reed.id)!;
    expect(r).toMatchObject({ kind: 'tree', sizeClass: 'maintained', existing: false, idIndex: ids.get(reed.id) });
    expect(r.season.fruit).toBe('ripe');
    expect(r.screen.center.u).toBeLessThan(W / 2);                                         // x = 10 is left of the camera at x = 15 looking +y
    expect(m.plants.find(x => x.id === fig.id)!.existing).toBe(true);
    expect(m.sun.night).toBe(false); expect(m.sun.altitudeDeg).toBeGreaterThan(50);
    expect(m.shot.eyeAboveGroundM).toBeCloseTo(1.6);
    const text = JSON.stringify(m) + compilePrompt(m).text;
    expect(text).not.toContain('Secret Street');
    expect(text).not.toContain(String(p.settings.location.lat)); expect(text).not.toContain(String(p.settings.location.lon));
  });

  it('the ID pass replaces estimated boxes with counted pixels and drops what is hidden', () => {
    const { p, reed, fig } = yard();
    const m = buildManifest({ project: p, shot: shotAt(), ground: null, baseSource: 'primitive' });
    const id = blank([0, 0, 0]);
    paint(id, 10, 10, 20, 30, idColor(idIndexMap(p).get(reed.id)!));                       // only the avocado made it into the picture
    const refined = refineWithIdPass(m, id);
    expect(refined.plants.map(x => x.id)).toEqual([reed.id]);
    expect(refined.plants[0].screen).toMatchObject({ counted: true, box: { u0: 10, v0: 10, u1: 20, v1: 30 } });
    expect(refined.plants[0].screen.coverage).toBeCloseTo(200 / (W * H));
    expect(refined.structures).toEqual([]); expect(refined.plants.find(x => x.id === fig.id)).toBeUndefined();
  });
});

describe('prompt', () => {
  it('says what is fixed, what each thing is, and what must not be invented', () => {
    const { p } = yard();
    const m = buildManifest({ project: p, shot: shotAt('2025-01-20', 15 * 60), ground: null, baseSource: 'photo' });
    const c = compilePrompt(m);
    for (const s of ['SCENE', 'WHAT IS FIXED', 'GROUND', 'BUILDINGS', 'PLANTS (2 in view', 'STYLE', 'Mid January, 15:00', 'real photo of this place', 'mown lawn', 'USDA zone']) expect(c.text, s).toContain(s);
    expect(c.negative).toContain('garden furniture');
    expect(c.regions.length).toBe(2 + 2 + 1);
    expect(c.summarized).toBe(0);
  });
  it('folds the smallest plants into a count when the text must be short', () => {
    const { p } = yard();
    const m = buildManifest({ project: p, shot: shotAt(), ground: null, baseSource: 'primitive' });
    const full = compilePrompt(m), short = compilePrompt(m, { maxChars: full.text.length - 200 });
    expect(short.summarized).toBeGreaterThan(0);
    expect(short.text).toMatch(/Also \d small or distant plant/);
    expect(short.text.length).toBeLessThan(full.text.length);
  });
});

describe('trust and compositing', () => {
  it('a photo is kept except where the plan adds things; a scan is never kept as-is; plain 3D is all repainted', () => {
    expect(trustFor('none', 'photo')).toBe(1); expect(trustFor('plant.new', 'photo')).toBe(0); expect(trustFor('plant.existing', 'photo')).toBe(1);
    expect(trustFor('plant.new', 'photo', 'plate')).toBe(1);                               // the plate stage adds nothing
    expect(trustFor('structure', 'scan')).toBeGreaterThan(trustFor('none', 'scan')); expect(trustFor('structure', 'scan')).toBeLessThan(1);
    expect(trustFor('structure', 'primitive')).toBe(0);
  });
  it('kept pixels come back bit for bit', () => {
    const { p, reed } = yard();
    const id = blank([0, 0, 0]); paint(id, 0, 0, 32, H, idColor(idIndexMap(p).get(reed.id)!));
    const trust = buildTrustRaster(id, pixelClasses(p), 'photo');
    expect(trust.data[0]).toBe(0); expect(trust.data[(40 + 0 * W) * 4]).toBe(255);
    const out = composite(blank([10, 20, 30]), blank([200, 200, 200]), trust);
    expect([...out.data.slice(0, 3)]).toEqual([200, 200, 200]);                            // repainted side
    expect([...out.data.slice(40 * 4, 40 * 4 + 3)]).toEqual([10, 20, 30]);                 // kept side
    expect(() => composite(blank([0, 0, 0]), { width: 1, height: 1, data: new Uint8ClampedArray(4) }, trust)).toThrow();
    expect(keptPixelDrift(blank([10, 20, 30]), blank([10, 20, 30]), trust).severity).toBe('info');
    expect(keptPixelDrift(blank([10, 20, 30]), blank([60, 70, 80]), trust)).toMatchObject({ severity: 'fail', value: 50 });
  });
});

describe('lowering to a service', () => {
  const packet = (): RenderPacket => {
    const { p, reed } = yard();
    const id = blank([0, 0, 0]); paint(id, 0, 0, 32, H, idColor(idIndexMap(p).get(reed.id)!));
    const m = buildManifest({ project: p, shot: shotAt(), ground: null, baseSource: 'photo' });
    return { shot: shotAt(), manifest: m, style: 'documentary', hash: 'x', passes: { base: blank([90, 90, 90]), depth: blank([5, 5, 5]), instanceId: id, trust: buildTrustRaster(id, pixelClasses(p), 'photo'), annotation: blank([1, 2, 3]) } };
  };
  it('a full-featured service gets base, mask and depth, and nothing is lost', () => {
    const pk = packet(), r = lower(pk, compilePrompt(pk.manifest), mockProvider().capabilities, 'plants', 7);
    expect(r.images.map(i => i.role)).toEqual(['base', 'mask', 'control.depth']);
    expect(r.degraded).toEqual([]); expect(r.seed).toBe(7); expect(r.regions.length).toBeGreaterThan(0);
    expect(r.images[1].raster.data[0]).toBe(255);                                          // repaint where the plan adds a tree
  });
  it('an instruction-only service gets an annotated picture, and the result says what was lost', () => {
    const pk = packet(), caps = mockProvider({ mask: 'none', controls: [], regionalPrompts: false, seed: false, maxLongSidePx: 32 }).capabilities;
    const r = lower(pk, compilePrompt(pk.manifest), caps, 'plants', 7);
    expect(r.images.map(i => i.role)).toEqual(['base', 'annotation']);
    expect(r.regions).toEqual([]); expect(r.seed).toBeUndefined();
    expect(r.degraded.length).toBe(3);                                                     // no mask, no depth, smaller picture
  });
  it('helpers', () => {
    expect(fitLongSide(4000, 3000, 2048)).toEqual({ width: 2048, height: 1536 }); expect(fitLongSide(800, 600, 2048)).toEqual({ width: 800, height: 600 });
    const hard = repaintMask({ width: 2, height: 1, data: Uint8ClampedArray.from([153, 153, 153, 255, 51, 51, 51, 255]) }, false);
    expect([hard.data[0], hard.data[4]]).toEqual([0, 255]);
  });
});

describe('pipeline with the stand-in service', () => {
  const guides = (p: ReturnType<typeof yard>['p'], treeId: string) => async (): Promise<GuidePasses> => {
    const id = blank([0, 0, 0]); paint(id, 8, 8, 24, 40, idColor(idIndexMap(p).get(treeId)!));
    return { base: blank([120, 110, 100]), beauty: blank([1, 1, 1]), depth: blank([9, 9, 9]), instanceId: id };
  };
  it('paints only where the plan adds something and returns the rest of the photo untouched', async () => {
    const { p, reed } = yard();
    const out = await renderShot({ project: p, shot: shotAt(), ground: null, baseSource: 'photo', seed: 3 }, { renderGuides: guides(p, reed.id), provider: mockProvider({}, { drift: 9 }), now: () => new Date('2026-11-14T00:00:00Z') });
    const px = (u: number, v: number) => [...out.image.data.slice((v * W + u) * 4, (v * W + u) * 4 + 3)];
    expect(px(0, 0)).toEqual([120, 110, 100]);                                             // kept: exactly the photo, despite the service's drift
    expect(px(16, 20)).toEqual([105, 149, 81]);                                            // repainted by the stand-in (leaf green + drift)
    expect(out.findings[0]).toMatchObject({ check: 'kept-pixels', severity: 'warn', value: 9 });
    expect(out).toMatchObject({ provider: 'mock', model: 'mock-1', seed: 3, createdAt: '2026-11-14T00:00:00.000Z' });
    expect(out.degraded).toEqual(['Preview only: no render service was called.']);
  });
  it('the packet hash is stable and changes when the plan or the season changes', async () => {
    const { p, reed } = yard();
    const run = (shot: Shot) => renderShot({ project: p, shot, ground: null, baseSource: 'photo' }, { renderGuides: guides(p, reed.id), provider: mockProvider() });
    const a = await run(shotAt()), b = await run(shotAt());
    expect(a.packetHash).toBe(b.packetHash);
    expect((await run(shotAt('2025-01-15'))).packetHash).not.toBe(a.packetHash);
    reed.targetCanopyDiameterM = 5;
    expect((await run(shotAt())).packetHash).not.toBe(a.packetHash);
    const m = buildManifest({ project: p, shot: shotAt(), ground: null, baseSource: 'photo' });
    expect(packetHash(m, {}, 'documentary')).toMatch(/^[0-9a-f]{8}$/);
    expect(lookAt({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 }, 50).yawDeg).toBe(0);
  });
});
