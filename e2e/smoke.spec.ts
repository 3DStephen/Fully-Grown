// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

// Plan coordinates → mouse positions: read the live view from the store exposed on window.
async function at(page: Page, xFt: number, yFt: number) {
  const box = (await page.getByTestId('plan').boundingBox())!;
  const v = await page.evaluate(() => (window as any).__store.getState().view);
  const m = 0.3048, a = (v.rot * Math.PI) / 180;
  const dx = (xFt * m - v.cx) * v.scale, dy = -(yFt * m - v.cy) * v.scale;
  return { x: box.x + box.width / 2 + dx * Math.cos(a) - dy * Math.sin(a), y: box.y + box.height / 2 + dx * Math.sin(a) + dy * Math.cos(a) };
}
async function click(page: Page, xFt: number, yFt: number) {
  const p = await at(page, xFt, yFt);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400); // stay clear of the double-click window
}
async function drawRect(page: Page, tool: string, x0: number, y0: number, x1: number, y1: number) {
  await page.getByTestId(`tool-${tool}`).click();
  for (const [x, y] of [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]) await click(page, x, y);
  await page.keyboard.press('Enter');
}
async function dragFromPalette(page: Page, species: string, xFt: number, yFt: number) {
  // the plant tray opens from Plants on the tool rail
  if (!(await page.evaluate(() => (window as any).__store.getState().trayOpen))) await page.getByTestId('plants-open').click();
  await expect(page.getByTestId(`palette-${species}`)).toBeVisible();
  await page.waitForTimeout(250); // tray slide-in
  await page.getByTestId(`palette-${species}`).scrollIntoViewIfNeeded();
  const card = (await page.getByTestId(`palette-${species}`).boundingBox())!;
  await page.mouse.move(card.x + 20, card.y + 15);
  await page.mouse.down();
  const p = await at(page, xFt, yFt);
  await page.mouse.move(p.x - 30, p.y - 30, { steps: 4 });
  await page.mouse.move(p.x, p.y, { steps: 4 });
  await page.mouse.up();
}
// every folded section starts open in tests (inputs inside must be visible to fill them)
test.beforeEach(async ({ page }) => { await page.addInitScript(() => { try { localStorage.setItem('landscaping-tool:sections', JSON.stringify({ __all: true })); } catch { /* */ } }); });
const state = (page: Page) => page.evaluate(() => (window as any).__store.getState().project);

test('draw a lot, place plants, see rules, sun, optimizer and export', async ({ page }) => {
  const external: string[] = [];
  page.on('request', r => { if (!r.url().startsWith('http://localhost') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 15, cy: 12, scale: 16, rot: 0 } }));

  // planting zone 100 × 80 ft, a structure, a lawn, a gravel path and a trellis
  await drawRect(page, 'zone', 0, 0, 100, 80);
  expect((await state(page)).zones[0].path.anchors).toHaveLength(4);
  await page.evaluate(() => { const s = (window as any).__store; s.setState({ selection: [s.getState().project.zones[0].id] }); });
  await expect(page.getByTestId('zone-width')).toHaveText(`100' 0"`);
  await expect(page.getByTestId('zone-height')).toHaveText(`80' 0"`);
  await expect(page.getByTestId('zone-perimeter')).toHaveText(`360' 0"`);
  await expect(page.getByTestId('zone-area')).toHaveText('8,000 sq ft');
  await page.screenshot({ path: process.env.ZONE_SHOT ?? 'test-results/zone-stats.png' });
  await drawRect(page, 'structure', 40, 50, 70, 70);
  await page.getByTestId('tool-area').click();
  await page.getByTestId('area-type').selectOption('flowerBed');
  for (const [x, y] of [[5, 60], [25, 60], [25, 75], [5, 75]]) await click(page, x, y);
  await page.keyboard.press('Enter');
  await page.getByTestId('tool-path').click();
  await page.getByTestId('path-style').selectOption('flagstone');
  await click(page, 30, 5); await click(page, 30, 45);
  await page.keyboard.press('Enter');
  await page.getByTestId('tool-trellis').click();
  await click(page, 50, 8); await click(page, 92, 8);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('vine-tally')).toHaveText(`42' 0" trellis → 7 vines`);
  let p = await state(page);
  expect([p.structures.length, p.areas.length, p.paths.length, p.trellises.length]).toEqual([1, 1, 1, 1]);

  // plants: one in the open, one too close to it → both show the red violation state
  await dragFromPalette(page, 'reed_avocado', 15, 30);
  await dragFromPalette(page, 'fuerte_avocado', 22, 30);
  p = await state(page);
  expect(p.plants.map((x: any) => x.label)).toEqual(['Reed Avocado', 'Fuerte Avocado']);
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(2);
  await expect(page.getByTestId('violations')).toContainText('Canopy gap');

  // nudge the selected plant away with Shift+arrow (5 ft each) until the gap rule is met
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(0);

  // undo / redo
  await page.getByTestId('undo').click();
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(2);
  await page.getByTestId('redo').click();
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(0);

  // sun analysis finishes and the heatmap legend shows
  await page.getByTestId('tab-sun').click();
  await page.getByTestId('heatmap-toggle').click();
  await expect(page.getByTestId('sun-status')).toContainText('Sun ready', { timeout: 60_000 });
  await expect(page.getByTestId('sun-table')).toContainText('Reed Avocado');
  await expect(page.getByTestId('legend')).toContainText('hours per day');
  await page.getByTestId('scrub-check').check();
  await expect(page.getByTestId('shadows')).toBeVisible();

  // optimizer: add trees via counts, run, preview, apply
  await page.getByTestId('tab-optimizer').click();
  await expect(page.getByTestId('opt-summary')).toContainText('Rearranges 2 trees');
  await expect(page.getByTestId('room-left').first()).toContainText('more 7 ft trees');
  await page.getByTestId('opt-run').click();
  await page.getByTestId('opt-continue').click();
  await expect(page.getByTestId('layouts')).toBeVisible({ timeout: 90_000 });
  expect(await page.locator('.chips button').count()).toBeGreaterThanOrEqual(4); // Current + 3 layouts
  await expect(page.getByTestId('layout-card').getByTestId('room-left')).toBeVisible();
  // flipping between Current and layouts doesn't move the arrows
  const nextBtn = page.getByRole('button', { name: 'Next' });
  const y0 = (await nextBtn.boundingBox())!.y;
  await nextBtn.click(); await nextBtn.click(); await nextBtn.click(); await nextBtn.click();
  await page.getByRole('button', { name: 'Previous' }).click();
  expect((await nextBtn.boundingBox())!.y).toBe(y0);
  await page.getByTestId('layout-0').click();
  await page.getByTestId('opt-apply').click();
  p = await state(page);
  expect(p.plants).toHaveLength(2);
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(0);

  // export
  await page.getByTestId('file-menu').click();
  await page.getByTestId('menu-export').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-run').click()]);
  expect(download.suggestedFilename()).toMatch(/unreal\.json$/);

  expect(external).toEqual([]); // no runtime network calls
});

test('editing: move, duplicate, snap-to-valid, points, measure, compass, background, save and restore', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 15, cy: 12, scale: 16, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 100, 80);
  await dragFromPalette(page, 'cara_cara_orange', 30, 40);
  const plants = async () => (await state(page)).plants as any[];
  const ftOf = (m: number) => m / 0.3048;

  // drag-move the plant
  let a = await at(page, 30, 40), b = await at(page, 50, 40);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  expect(ftOf((await plants())[0].pos.x)).toBeCloseTo(50, 0);

  // Alt-drag duplicates; dropping too close shows guides + violation; Shift-drop snaps to a valid spot
  a = await at(page, 50, 40); b = await at(page, 56, 40);
  await page.keyboard.down('Alt');
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 });
  await expect(page.locator('.guide').first()).toBeVisible();
  await expect(page.locator('.guide text').first()).toContainText('need 8\' 0"');
  await page.mouse.up();
  await page.keyboard.up('Alt');
  expect(await plants()).toHaveLength(2);
  expect((await plants())[1].label).toBe('Cara Cara Orange');
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(2);
  a = await at(page, 56, 40); b = await at(page, 58, 40);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.keyboard.down('Shift'); await page.mouse.up(); await page.keyboard.up('Shift');
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(0);

  // canopy size via typed input; height follows
  await page.getByTestId('canopy-input').fill('14');
  await page.getByTestId('canopy-input').press('Enter');
  expect(ftOf((await plants())[1].targetCanopyDiameterM)).toBeCloseTo(14, 3);

  // box-select both, delete, undo
  a = await at(page, 40, 30); b = await at(page, 80, 52);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
  expect(await page.evaluate(() => (window as any).__store.getState().selection.length)).toBe(2);
  await page.keyboard.press('Delete');
  expect(await plants()).toHaveLength(0);
  await page.keyboard.press('Control+z');
  expect(await plants()).toHaveLength(2);

  // edit points: select the zone with the point tool; drag a corner; numeric edit; insert + delete a point
  await page.keyboard.press('a');
  await click(page, 100, 40);
  a = await at(page, 100, 80); b = await at(page, 110, 80);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  let anchors = (await state(page)).zones[0].path.anchors;
  expect(ftOf(anchors[2].p.x)).toBeCloseTo(110, 1);
  await page.getByTestId('anchor-x').fill(`100'`);
  await page.getByTestId('anchor-x').press('Enter');
  anchors = (await state(page)).zones[0].path.anchors;
  expect(ftOf(anchors[2].p.x)).toBeCloseTo(100, 3);
  await page.waitForTimeout(400);
  { const q = await at(page, 50, 0); await page.mouse.dblclick(q.x, q.y); } // double-click an edge → new point
  expect((await state(page)).zones[0].path.anchors).toHaveLength(5);
  await page.keyboard.press('Delete');
  expect((await state(page)).zones[0].path.anchors).toHaveLength(4);

  // measure tool
  await page.keyboard.press('m');
  a = await at(page, 10, 10); b = await at(page, 40, 10);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
  await expect(page.getByTestId('measure')).toHaveText(`30' 0"`);

  // datum + compass
  await page.keyboard.press('d');
  await click(page, 0, 0);
  expect((await state(page)).datum).toEqual({ x: 0, y: 0 });
  const c = (await page.getByTestId('compass').boundingBox())!;
  await page.mouse.move(c.x + 32, c.y + 10); await page.mouse.down(); await page.mouse.move(c.x + 60, c.y + 32, { steps: 4 }); await page.mouse.up();
  expect((await state(page)).settings.northAngleDeg).toBeGreaterThan(60);

  // background image: import, then set scale from a typed distance
  const png = await page.evaluate(async () => {
    const cv = document.createElement('canvas'); cv.width = 400; cv.height = 300;
    const g = cv.getContext('2d')!; g.fillStyle = '#9c9'; g.fillRect(0, 0, 400, 300); g.fillStyle = '#333'; g.fillRect(50, 50, 300, 4);
    return cv.toDataURL('image/png').split(',')[1];
  });
  await page.getByTestId('bg-input').setInputFiles({ name: 'yard.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(page.getByTestId('align-bar')).toContainText('point 1 of 2');
  const bg0 = (await state(page)).background.transform;
  // zoom out so both reference points sit clear of the floating bars
  await page.evaluate(() => { const st = (window as any).__store; const v = st.getState().view; st.setState({ view: { ...v, scale: v.scale * 0.6 } }); });
  const imgPt = (u: number, v: number) => ({ x: ftOf(bg0.offset.x + bg0.scale * u), y: ftOf(bg0.offset.y - bg0.scale * v) });
  let q = imgPt(50, 52); await click(page, q.x, q.y);
  q = imgPt(350, 52); await click(page, q.x, q.y);
  await page.getByTestId('align-distance').fill(`60'`);
  await page.getByTestId('align-distance').press('Enter');
  const bg1 = (await state(page)).background;
  expect(ftOf(bg1.transform.scale * 300)).toBeCloseTo(60, 1);
  expect(bg1.locked).toBe(true);

  // autosave → reload → restore brings everything back (including the image)
  await page.waitForTimeout(2600);
  await page.reload();
  await page.getByTestId('restore-yes').click();
  const restored = await state(page);
  expect(restored.plants).toHaveLength(2);
  expect(restored.zones[0].path.anchors).toHaveLength(4);
  expect(restored.background.blobKey).toBe('background.png');
  expect(await page.evaluate(() => (window as any).__store.getState().bgBlob instanceof Blob)).toBe(true);

  // Save → .plants file → Open restores the same project
  await page.evaluate(() => { delete (window as any).showSaveFilePicker; });
  await page.getByTestId('file-menu').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('menu-save').click()]);
  const path = await download.path();
  await page.evaluate(() => (window as any).__store.getState().update((p: any) => { p.plants = []; p.zones = []; }));
  await page.getByTestId('open-input').setInputFiles({ name: 'garden.plants', mimeType: 'application/zip', buffer: readFileSync(path) });
  await expect.poll(async () => (await state(page)).plants.length).toBe(2);
  expect((await state(page)).zones[0].path.anchors).toHaveLength(4);
  expect((await state(page)).background.transform.scale).toBeCloseTo(bg1.transform.scale, 9);
});

test('zones, view rotation, status icons and trellis optimizer options', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 20, cy: 12, scale: 9, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 60, 50);
  await drawRect(page, 'zone', 70, 0, 130, 50);
  expect((await state(page)).zones.map((z: any) => z.label)).toEqual(['Garden area 1', 'Garden area 2']);

  // a structure that shades the ground north of it, and two trees: one in deep shade, one in the open
  await drawRect(page, 'structure', 10, 20, 50, 30);
  await page.evaluate(() => (window as any).__store.getState().update((p: any) => { p.structures[0].heightM = 12; p.settings.sun.preset = 'winterSolstice'; }));
  await dragFromPalette(page, 'santa_teresa_lemon', 30, 36);
  await dragFromPalette(page, 'cara_cara_orange', 100, 25);
  await page.getByTestId('tab-sun').click();
  await expect(page.getByTestId('sun-status')).toContainText('Sun ready', { timeout: 60_000 });
  const stacks = page.getByTestId('status-stack');
  await expect(stacks).toHaveCount(2);
  await expect(stacks.nth(0).locator('[data-badge="sun"]')).toHaveAttribute('data-status', 'bad');
  await expect(stacks.nth(1).locator('[data-badge="sun"]')).toHaveAttribute('data-status', 'ok');
  // the old single warning badge is gone; the stack shows one icon per warning type instead
  await expect(page.locator('[data-kind="plant"] [data-badge="warning"]')).toHaveCount(0);

  // view rotation: changes nothing in the project, rotates the compass, and clicks still land on the right spot
  const before = JSON.stringify(await state(page));
  await page.getByTestId('tab-layers').click();
  await page.getByTestId('view-rot-input').fill('30');
  await page.getByTestId('view-rot-input').press('Enter');
  expect(await page.evaluate(() => (window as any).__store.getState().view.rot)).toBe(30);
  expect(JSON.stringify(await state(page))).toBe(before);
  await page.keyboard.press('Escape');
  await page.keyboard.press('v');
  const p0 = await at(page, 100, 25), p1 = await at(page, 110, 25);
  await click(page, 100, 25); // select first, then drag (same rule as 3D)
  await page.mouse.move(p0.x, p0.y); await page.mouse.down(); await page.mouse.move(p1.x, p1.y, { steps: 5 }); await page.mouse.up();
  const orange = (await state(page)).plants[1];
  expect(orange.pos.x / 0.3048).toBeCloseTo(110, 0);
  expect(orange.pos.y / 0.3048).toBeCloseTo(25, 0);
  await page.getByTestId('tab-layers').click();
  await page.getByTestId('view-rot-input').fill('0');
  await page.getByTestId('view-rot-input').press('Enter');

  // trellis in zone 2: clearance setting + optimizer options
  await page.getByTestId('tool-trellis').click();
  await click(page, 80, 8); await click(page, 110, 8);
  await page.keyboard.press('Enter');
  await page.getByTestId('trellis-gap').fill(`5'`);
  await page.getByTestId('trellis-gap').press('Enter');
  expect((await state(page)).trellises[0].gapOverrideM / 0.3048).toBeCloseTo(5, 5);
  await expect(page.getByTestId('allow-rotation')).toHaveCount(0);   // new vine rows start locked
  const lockBox = async () => (await page.getByTestId('locked').boundingBox())!;
  const lb0 = await lockBox();
  await page.getByTestId('locked').uncheck();
  expect(await lockBox()).toEqual(lb0);                                 // the checkbox doesn't move when toggled
  await page.getByTestId('allow-rotation').check();

  // optimizer: pick zone 2; only its tree and trellis move
  await page.getByTestId('tab-optimizer').click();
  await page.getByTestId('opt-zone').selectOption({ label: 'Garden area 2' });
  await expect(page.getByTestId('opt-summary')).toContainText('Rearranges 1 tree and 1 vine row');
  await page.getByTestId('opt-run').click();
  await page.getByTestId('opt-continue').click();
  await expect(page.getByTestId('layouts')).toBeVisible({ timeout: 120_000 });
  const lemonBefore = (await state(page)).plants[0].pos;
  await page.getByTestId('opt-apply').click();
  const after = await state(page);
  expect(after.plants).toHaveLength(2);
  expect(after.plants.find((p: any) => p.speciesId === 'santa_teresa_lemon').pos).toEqual(lemonBefore);
  // zone 2's preferences were saved on the zone
  expect(after.zones[1].optimizer.weights.sun).toBe(8);
  for (const p of after.plants.filter((q: any) => q.speciesId === 'cara_cara_orange')) expect(p.pos.x / 0.3048).toBeGreaterThan(70);
  await expect(page.locator('[data-kind="trellis"][data-violation="true"]')).toHaveCount(0);
});

test('gap fill, muted warnings, size labels and arrow-key panning', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 12, cy: 9, scale: 14, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 70, 50);
  await dragFromPalette(page, 'flora_gold_apricot', 20, 25);
  await dragFromPalette(page, 'flora_gold_apricot', 50, 25);
  await expect(page.getByTestId('canopy-size').first()).toHaveText(`12' canopy`);

  // chill warning on an apricot → mute for all apricots → listed in Settings, gone from both trees
  await expect(page.locator('[data-badge="chill"]')).toHaveCount(2);
  await page.getByTestId('mute-chill').click();
  await expect(page.locator('[data-badge="chill"]')).toHaveCount(0);
  await expect(page.getByTestId('muted-chill')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByTestId('file-menu').click();
  await page.getByTestId('settings-open').click();
  await expect(page.getByTestId('muted-list')).toContainText('Chill hours — all Flora Gold Apricot');
  await page.getByTestId('settings-close').click();

  // arrow keys pan the view when nothing is selected
  const v0 = await page.evaluate(() => (window as any).__store.getState().view);
  await page.keyboard.press('ArrowRight');
  const v1 = await page.evaluate(() => (window as any).__store.getState().view);
  expect(v1.cx).toBeGreaterThan(v0.cx);
  expect(v1.cy).toBeCloseTo(v0.cy, 9);

  // fill gaps on the current design: curved beds appear, labelled with size; turning it off removes them
  await page.getByTestId('tab-optimizer').click();
  await page.getByTestId('fill-gaps').check();
  await expect.poll(async () => (await state(page)).areas.filter((a: any) => a.generatedBy).length).toBeGreaterThan(0);
  for (const a of (await state(page)).areas) expect(a.path.anchors.length).toBeGreaterThan(4);
  await page.evaluate(() => (window as any).__store.setState((st: any) => ({ view: { ...st.view, scale: 45 } })));
  await expect(page.getByTestId('area-size').first()).toContainText('sq ft');
  await page.evaluate(() => (window as any).__store.setState((st: any) => ({ view: { ...st.view, scale: 14 } })));
  // no bed is longer than the 6 ft maximum
  for (const a of (await state(page)).areas) {
    const xs = a.path.anchors.map((q: any) => q.p.x), ys = a.path.anchors.map((q: any) => q.p.y);
    expect(Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 0.3048).toBeLessThanOrEqual(6.2);
  }
  await page.getByTestId('opt-settings').locator('summary').click();
  await page.getByTestId('fill-min-width').fill(`10'`);
  await page.getByTestId('fill-min-width').press('Enter');
  await expect.poll(async () => (await state(page)).zones[0].optimizer.fillMinWidthM / 0.3048).toBeCloseTo(10, 5);
  await page.getByTestId('fill-gaps').uncheck();
  await expect.poll(async () => (await state(page)).areas.length).toBe(0);

  // fill can be turned on after optimizing too: the previewed and applied layout get beds
  await page.getByTestId('opt-run').click();
  await expect(page.getByTestId('opt-confirm')).toContainText('2 unlocked objects');
  await expect(page.getByTestId('opt-confirm')).toContainText('0 locked objects will stay put');
  await page.getByTestId('opt-continue').click();
  await expect(page.getByTestId('layouts')).toBeVisible({ timeout: 90_000 });
  await page.getByTestId('fill-gaps').check();
  await expect(page.locator('[data-kind="area"][data-generated="true"]').first()).toBeVisible();
  await page.getByTestId('opt-apply').click();
  const after = await state(page);
  expect(after.areas.filter((a: any) => a.generatedBy).length).toBeGreaterThan(0);
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(0);
});

test('user-defined plant, gray plants under the heatmap, grape vine label', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 12, cy: 9, scale: 14, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 70, 50);

  // define a plant
  if (!(await page.getByTestId('new-plant').isVisible())) await page.getByTestId('plants-open').click();
  await page.getByTestId('new-plant').click();
  await page.getByTestId('cp-name').fill('Persimmon');
  await page.getByTestId('cp-width').fill(`14'`);
  await page.getByTestId('cp-width').press('Tab');
  await page.getByTestId('cp-deciduous').check();
  await page.getByTestId('cp-save').click();
  const sp = (await state(page)).customSpecies[0];
  expect(sp).toMatchObject({ displayName: 'Persimmon', deciduous: true, leafOffMonths: [12, 1, 2] });
  expect(sp.defaultTargetSpreadM / 0.3048).toBeCloseTo(14, 3);
  await dragFromPalette(page, sp.id, 30, 25);
  const pl = (await state(page)).plants[0];
  expect(pl).toMatchObject({ label: 'Persimmon', speciesId: sp.id });
  await expect(page.getByTestId('canopy-size').first()).toHaveText(`14' canopy`);

  // a grape vine trellis shows its name, vine count and length
  await page.getByTestId('tool-trellis').click();
  await click(page, 10, 45); await click(page, 52, 45);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('trellis-label')).toContainText('Grape Vine');
  await expect(page.getByTestId('trellis-label')).toContainText(`7 vines · 42' 0"`);

  // heatmap on: plant circles turn gray (icons keep their colors)
  const fill = () => page.locator('[data-kind="plant"] circle').first().getAttribute('fill');
  expect(await fill()).toBe(sp.color);
  await page.getByTestId('tab-sun').click();
  await page.getByTestId('heatmap-toggle').click();
  await expect(page.getByTestId('sun-status')).toContainText('Sun ready', { timeout: 60_000 });
  await expect.poll(fill).toBe('#8a8a8a');
});

test('2 in snapping, point editing with the select tool, Alt-drag duplicates, vine highlight and clearance', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 12, cy: 9, scale: 14, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 70, 50);
  await drawRect(page, 'structure', 40, 30, 60, 45);
  const step = 0.3048 / 6; // the default snap step, 2 in (DEFAULTS.snapStepM in src/lib/config.ts)
  const onGrid = (m: number) => Math.abs(m / step - Math.round(m / step)) < 1e-6;

  // a dropped tree lands on the 2 in grid; dragging keeps it there; selecting it shows Properties
  await page.getByTestId('tab-sun').click();
  await dragFromPalette(page, 'santa_teresa_lemon', 15.13, 12.41);
  let pl = (await state(page)).plants[0];
  expect(onGrid(pl.pos.x) && onGrid(pl.pos.y)).toBe(true);
  await expect(page.getByTestId('properties')).toBeVisible();
  let a = await at(page, 15.13, 12.41), b = await at(page, 19.07, 13.33);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  pl = (await state(page)).plants[0];
  expect(onGrid(pl.pos.x) && onGrid(pl.pos.y)).toBe(true);

  // Alt-drag duplicates a structure
  a = await at(page, 50, 37); b = await at(page, 50, 20);
  await click(page, 50, 37);
  await page.keyboard.down('Alt');
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  await page.keyboard.up('Alt');
  expect((await state(page)).structures).toHaveLength(2);
  await page.keyboard.press('Control+z');
  expect((await state(page)).structures).toHaveLength(1);

  // with the Select tool: click the structure, drag one of its corners, double-click an edge to add a point
  await page.keyboard.press('v');
  await click(page, 50, 37);
  a = await at(page, 60, 45); b = await at(page, 62, 47);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  let st = (await state(page)).structures[0];
  expect(st.path.anchors[2].p.x / 0.3048).toBeCloseTo(62, 5);
  await page.waitForTimeout(400);
  const e1 = await at(page, 50, 30); await page.mouse.dblclick(e1.x, e1.y);
  st = (await state(page)).structures[0];
  expect(st.path.anchors).toHaveLength(5);
  expect(st.path.anchors[1].p.y / 0.3048).toBeCloseTo(30, 5);

  // a vine row too close to the structure is highlighted like a tree, around its whole foliage band
  await page.getByTestId('tool-trellis').click();
  await click(page, 30, 26); await click(page, 60, 26);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('trellis-violation')).toBeVisible();
  await expect(page.getByTestId('violations')).toContainText('from Building 1; needs 10.00 ft');
});

test('existing foliage ignores rules, is drawn black, and others keep clear of it', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 12, cy: 9, scale: 14, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 50, 40);
  await dragFromPalette(page, 'black_mulberry', 58, 20);               // outside the zone
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(1);
  await page.getByTestId('ignore-rules').check();
  await expect(page.locator('[data-kind="plant"][data-violation="true"]')).toHaveCount(0);
  await expect(page.locator('[data-existing="true"]')).toHaveAttribute('fill', '#000000');
  await expect(page.getByTestId('existing-icon')).toBeVisible();
  await expect(page.getByTestId('locked')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await dragFromPalette(page, 'cara_cara_orange', 46, 20);             // too close to it
  await expect(page.getByTestId('violations')).toContainText('Canopy gap to Everbearing Mulberry');
});

test('3D view: toggle, drag a tree along the ground, fly to it, back to 2D', async ({ page }) => {
  const external: string[] = [];
  page.on('request', r => { if (!r.url().startsWith('http://localhost') && !r.url().startsWith('data:') && !r.url().startsWith('blob:')) external.push(r.url()); });
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 15, cy: 12, scale: 16, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 100, 80);
  await drawRect(page, 'structure', 40, 50, 70, 70);
  await dragFromPalette(page, 'reed_avocado', 20, 20);
  const before = (await state(page)).plants[0].pos;

  await page.getByTestId('view-3d').click();
  await expect(page.getByTestId('view3d')).toBeVisible();
  await expect(page.getByTestId('view3d').locator('canvas')).toBeVisible();
  await page.getByTestId('tab-layers').click();
  await page.getByTestId('cam-top').click();
  await expect.poll(() => page.evaluate(() => (window as any).__view3d?.settled())).toBe(true);
  await page.waitForTimeout(300);

  // drag the tree 10 ft east in the top view
  const box = (await page.getByTestId('view3d').boundingBox())!;
  const m = 0.3048;
  const at3d = async (xM: number, yM: number, zM = 0) => {
    const p = await page.evaluate(([x, y, z]) => (window as any).__view3d.toScreen(x, y, z), [xM, yM, zM]);
    return { x: box.x + p.x, y: box.y + p.y };
  };
  const sp = (await state(page)).plants[0];
  // an unselected tree never moves: the first press only selects it (the drag orbits the camera instead)
  await page.evaluate(() => (window as any).__store.setState({ selection: [] }));
  let a = await at3d(before.x, before.y, 3);                   // canopy, not the trunk
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 80, a.y + 40, { steps: 5 });
  await page.mouse.up();
  expect((await state(page)).plants[0].pos).toEqual(before);
  expect(await page.evaluate(() => (window as any).__store.getState().selection)).toEqual([sp.id]);
  // selected: drag it 10 ft east (top view again, the orbit above moved the camera; selecting switched the panel to Properties)
  await page.evaluate(() => (window as any).__store.setState((st: any) => ({ camRequest: { preset: 'top', n: st.camRequest.n + 1 } })));
  await expect.poll(() => page.evaluate(() => (window as any).__view3d?.settled())).toBe(true);
  await page.waitForTimeout(300);
  a = await at3d(before.x, before.y, 3);
  const b = await at3d(before.x + 10 * m, before.y, 3);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move((a.x + b.x) / 2, a.y, { steps: 5 });
  await page.mouse.move(b.x, b.y, { steps: 5 });
  await page.mouse.up();
  const after = (await state(page)).plants[0].pos;
  expect(after.x - before.x).toBeGreaterThan(8 * m);
  expect(after.x - before.x).toBeLessThan(12 * m);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1 * m);
  expect((await state(page)).plants[0].id).toBe(sp.id);
  expect(await page.evaluate(() => (window as any).__store.getState().selection)).toEqual([sp.id]); // the drag selected the tree

  // undo puts it back; fly-to and presets don't change the design
  await page.getByTestId('undo').click();
  expect((await state(page)).plants[0].pos).toEqual(before);
  await page.evaluate(() => (window as any).__store.setState({ selection: [(window as any).__store.getState().project.plants[0].id] }));
  await page.locator('.fly3d').click();
  await expect.poll(() => page.evaluate(() => (window as any).__view3d?.settled())).toBe(true);
  await page.getByTestId('tab-layers').click();
  await page.getByTestId('shade3d').selectOption('clay');
  await page.getByTestId('cam-south').click();
  await expect.poll(() => page.evaluate(() => (window as any).__view3d?.settled())).toBe(true);
  expect((await state(page)).plants[0].pos).toEqual(before);

  await page.getByTestId('view-2d').click();
  await expect(page.getByTestId('view3d')).toHaveCount(0);
  await expect(page.getByTestId('plan')).toBeVisible();
  expect(external).toEqual([]);
});

test('number boxes: drag to adjust (one undo step), click still types', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 15, cy: 12, scale: 16, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 100, 80);
  await dragFromPalette(page, 'reed_avocado', 30, 30);
  const input = page.getByTestId('canopy-input');
  const before = (await state(page)).plants[0].targetCanopyDiameterM;
  const pastBefore = await page.evaluate(() => (window as any).__store.getState().past.length);
  const box = (await input.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2, { steps: 10 }); // 60 steps × ½ in = 2.5 ft
  expect(await page.evaluate(() => (window as any).__store.getState().scrubbing)).toBe(true);
  await page.mouse.up();
  const after = (await state(page)).plants[0].targetCanopyDiameterM;
  expect(after - before).toBeCloseTo(60 * 0.0127, 3);
  expect(await page.evaluate(() => (window as any).__store.getState().scrubbing)).toBe(false);
  expect(await page.evaluate(() => (window as any).__store.getState().past.length)).toBe(pastBefore + 1);
  await page.getByTestId('undo').click();
  expect((await state(page)).plants[0].targetCanopyDiameterM).toBeCloseTo(before, 6);
  // a plain click focuses the box with its text selected, so typing replaces it
  await input.click();
  await expect(input).toBeFocused();
  await page.keyboard.type('9');
  await page.keyboard.press('Enter');
  expect((await state(page)).plants[0].targetCanopyDiameterM).toBeCloseTo(9 * 0.3048, 4);
});

test('terrain tool: draw a face, extrude an edge 23°, ground setting, objects list, hide in 3D, elevation boxes', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 15, cy: 12, scale: 12, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 60, 40);
  await dragFromPalette(page, 'reed_avocado', 50, 20);
  // a flat yard face drawn with the terrain tool (G)
  await page.getByTestId('tool-terrain').click();
  for (const [x, y] of [[-10, -10], [70, -10], [70, 50], [-10, 50]]) await click(page, x, y);
  await page.keyboard.press('Enter');
  let p = await state(page);
  expect(p.terrain).toHaveLength(1);
  expect(p.terrain[0].path.anchors.every((a: any) => a.z === 0)).toBe(true);
  // pick point 2 (east side, bottom) and extrude the east edge out 30 ft, down 12' 9" = 23°
  await page.getByTestId('tool-select').click();
  const faceId = p.terrain[0].id;
  await page.evaluate((id: string) => (window as any).__store.setState({ selection: [id], selAnchor: { id, index: 1 }, panel: 'properties' }), faceId);
  await page.getByTestId('extrude-out').fill("30'"); await page.getByTestId('extrude-out').press('Enter');
  await page.getByTestId('extrude-down').fill("12' 9\""); await page.getByTestId('extrude-down').press('Enter');
  await page.getByTestId('extrude').click();
  p = await state(page);
  expect(p.terrain).toHaveLength(2);
  await expect(page.getByTestId('face-slope')).toHaveText(/Slope 23\.0°/);
  // raising a shared point raises it in both faces (welded)
  await page.evaluate((id: string) => (window as any).__store.setState({ selection: [id], selAnchor: { id, index: 1 } }), faceId);
  await page.getByTestId('point-z').fill('2');
  await page.getByTestId('point-z').press('Enter');
  p = await state(page);
  const shared = p.terrain.flatMap((f: any) => f.path.anchors).filter((a: any) => Math.abs(a.p.x - 70 * 0.3048) < 0.01 && Math.abs(a.p.y + 10 * 0.3048) < 0.01);
  expect(shared.map((a: any) => a.z)).toEqual([0.6096, 0.6096]);
  // ground = terrain: the tree's base shows the ground under it, and the blank box drags straight away
  await page.getByTestId('tab-layers').click();
  await page.getByTestId('ground-source').selectOption('terrain');
  const tree = p.plants[0].id;
  await page.evaluate((id: string) => (window as any).__store.setState({ selection: [id], selAnchor: null, panel: 'properties' }), tree);
  const base = page.getByTestId('base-elevation');
  await expect(base).toHaveAttribute('placeholder', /ground/);
  await base.scrollIntoViewIfNeeded(); // the Details panel scrolls inside its floating card
  const bb = (await base.boundingBox())!;
  await page.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await page.mouse.down();
  await page.mouse.move(bb.x + bb.width / 2 + 40, bb.y + bb.height / 2, { steps: 6 });
  await page.mouse.up();
  const z = (await state(page)).plants[0].elevationOverrideM;
  expect(z).toBeGreaterThan(0.2); // 20 steps × ½ in from the ground height (> 0 on the raised east side)
  // objects list: everything listed; hide the tree in 3D from there
  await page.getByTestId('tab-layers').click();
  await expect(page.getByTestId('objects-panel')).toContainText('Ground shapes (2)');
  await page.getByTestId(`obj-3d-${tree}`).click();
  expect((await state(page)).plants[0].hidden3d).toBe(true);
  // hide zones view option (Layers is still open: its button toggles it)
  await page.getByTestId('toggle-showZones').uncheck();
  await expect(page.locator('[data-kind="zone"]')).toHaveCount(0);
  // 3D Terrain view shows the terrain; switching away and back keeps the camera
  await page.getByTestId('view-3d').click();
  await page.getByTestId('view-3d-terrain').click();
  await expect(page.getByTestId('view3d')).toContainText('3D Terrain');
  await expect.poll(() => page.evaluate(() => !!(window as any).__view3d)).toBe(true);
  await page.evaluate(() => (window as any).__store.setState((st: any) => ({ camRequest: { preset: 'south', n: st.camRequest.n + 1 } })));
  await expect.poll(() => page.evaluate(() => (window as any).__view3d?.settled())).toBe(true);
  const cam = await page.evaluate(() => JSON.stringify((window as any).__store.getState().cam3d));
  await page.getByTestId('view-2d').click();
  await page.getByTestId('view-3d').click();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => JSON.stringify((window as any).__store.getState().cam3d))).toBe(cam);
});

test('select then move, the same in Plan and 3D: whole objects and their points', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 15, cy: 12, scale: 12, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 80, 60);
  await drawRect(page, 'structure', 30, 30, 50, 45);
  await page.getByTestId('tool-select').click();
  await page.evaluate(() => (window as any).__store.setState({ selection: [] }));
  const before = (await state(page)).structures[0].path.anchors[0].p;
  // Plan: pressing an unselected building and dragging only selects it
  let a = await at(page, 40, 38), b = await at(page, 40, 20);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 5 }); await page.mouse.up();
  expect((await state(page)).structures[0].path.anchors[0].p).toEqual(before);
  expect(await page.evaluate(() => (window as any).__store.getState().selection)).toHaveLength(1);
  await expect(page.getByTestId('properties')).toContainText('Building');
  // 3D: drag the selected building 10 ft south (top view, so screen down = plan −y)
  await page.getByTestId('view-3d').click();
  await expect.poll(() => page.evaluate(() => !!(window as any).__view3d)).toBe(true);
  await page.evaluate(() => (window as any).__store.setState((st: any) => ({ camRequest: { preset: 'top', n: st.camRequest.n + 1 } })));
  await expect.poll(() => page.evaluate(() => (window as any).__view3d?.settled())).toBe(true);
  await page.waitForTimeout(300);
  const box = (await page.getByTestId('view3d').boundingBox())!;
  const m = 0.3048;
  const at3d = async (x: number, y: number, z = 0) => { const p = await page.evaluate(([x, y, z]) => (window as any).__view3d.toScreen(x, y, z), [x, y, z]); return { x: box.x + p.x, y: box.y + p.y }; };
  a = await at3d(40 * m, 41 * m, 4.6); b = await at3d(40 * m, 31 * m, 4.6); // on the roof
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.up();
  const moved = (await state(page)).structures[0].path.anchors[0].p;
  expect(moved.x).toBeCloseTo(before.x, 2);
  expect((before.y - moved.y) / m).toBeGreaterThan(8);
  expect((before.y - moved.y) / m).toBeLessThan(12);
  // 3D: drag its first point (round handle at the corner) 5 ft west
  a = await at3d(moved.x, moved.y, 0); b = await at3d(moved.x - 5 * m, moved.y, 0);
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 6 }); await page.mouse.up();
  const pt = (await state(page)).structures[0].path.anchors[0].p;
  expect((moved.x - pt.x) / m).toBeGreaterThan(4);
  expect(Math.abs(pt.y - moved.y) / m).toBeLessThan(1);
  // one undo per drag
  await page.getByTestId('undo').click();
  expect((await state(page)).structures[0].path.anchors[0].p).toEqual(moved);
});

test('the new-tree ghost sits on the 2 in grid, where the tree will land', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => (window as any).__store.setState({ view: { cx: 12, cy: 9, scale: 14, rot: 0 } }));
  await drawRect(page, 'zone', 0, 0, 70, 50);
  await page.getByTestId('plants-open').click();
  await page.waitForTimeout(250);
  const card = (await page.getByTestId('palette-santa_teresa_lemon').boundingBox())!;
  await page.mouse.move(card.x + 20, card.y + 15);
  await page.mouse.down();
  const p = await at(page, 15.13, 12.41); // off the grid on purpose
  await page.mouse.move(p.x - 30, p.y - 30, { steps: 4 });
  await page.mouse.move(p.x, p.y, { steps: 4 });
  const step = 0.3048 / 6;
  const pos = await page.evaluate(() => { const c = document.querySelector('[data-kind="plant"]:not([data-id]) circle')!; return { x: +c.getAttribute('cx')!, y: +c.getAttribute('cy')! }; });
  expect(Math.abs(pos.x / step - Math.round(pos.x / step))).toBeLessThan(1e-6);
  expect(Math.abs(pos.y / step - Math.round(pos.y / step))).toBeLessThan(1e-6);
  await page.mouse.up();
});
