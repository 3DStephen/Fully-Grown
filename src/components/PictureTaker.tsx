// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// "Create a Picture", first version: photographs the 3D view itself (plant models included when they are switched on)
// from chosen cameras and light settings and saves the pictures. No render service yet; this is the free base image
// every later AI pass will start from, and the same cameras and files will feed it.
//   PictureTaker   lives inside the 3D canvas and does the photographing
//   CreatePicture  the button and its small panel, over the 3D view
import { useEffect, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { nanoid } from 'nanoid';
import { useStore } from '../store';
import { sceneBounds, worldToPlan } from '../lib/scene3d';
import { lookAt, toThree } from '../lib/render/camera';
import { capturePlan } from '../lib/render/capture';
import { buildManifest } from '../lib/render/manifest';
import { passPrompt } from '../lib/render/prompt';
import { savePicture } from '../lib/render/pictureStore';
import { PictureStudio } from './PictureStudio';
import { aerialShot, frameSize, orbitShots, withLight, LIGHT_LABEL, type LightSetting, type Orientation } from '../lib/render/shots';
import type { Shot } from '../lib/render/types';
import { Row } from './inputs';

const frames = (n: number) => new Promise<void>(done => { const step = (k: number) => (k <= 0 ? done() : requestAnimationFrame(() => step(k - 1))); step(n); });

export function PictureTaker({ controls }: { controls: React.RefObject<OrbitControlsImpl | null> }) {
  const gl = useThree(s => s.gl), camera = useThree(s => s.camera) as THREE.PerspectiveCamera;
  const job = useStore(s => s.pictureJob);
  const running = useRef(false);
  useEffect(() => {
    if (!job || running.current) return;
    running.current = true;
    const st = useStore.getState(), c = controls.current;
    const before = { showLabels: st.showLabels, showGrid: st.showGrid, showZones: st.showZones, selection: st.selection, scrub: st.scrub, pos: camera.position.clone(), fov: camera.fov, target: c?.target.clone() };
    const center = sceneBounds(st.project);
    void (async () => {
      const made: string[] = [];
      try {
        useStore.setState({ showLabels: false, showGrid: false, showZones: false, selection: [], selAnchor: null });
        for (const [i, shot] of job.shots.entries()) {
          useStore.setState({ pictureBusy: `Picture ${i + 1} of ${job.shots.length}…`, scrub: { ...useStore.getState().scrub, date: shot.when.date, minutes: shot.when.minutes } });
          const canvas = gl.domElement, plan = capturePlan(canvas.width, canvas.height, shot), t = toThree(shot.pose);
          // aim point well ahead of the camera (the orbit controls keep the camera looking at their target)
          const far = Math.max(5, Math.hypot(shot.pose.eye.x - center.cx, shot.pose.eye.y - center.cy, shot.pose.eye.z));
          camera.position.set(...t.position); camera.fov = plan.cameraFovYDeg; camera.updateProjectionMatrix();
          const aim = new THREE.Vector3(t.position[0] + (t.target[0] - t.position[0]) * far, t.position[1] + (t.target[1] - t.position[1]) * far, t.position[2] + (t.target[2] - t.position[2]) * far);
          if (c) { c.target.copy(aim); c.update(); } else camera.lookAt(aim);
          await frames(24);                       // let the light, the shadows and the plant models settle on the new view
          const out = document.createElement('canvas'); out.width = plan.outW; out.height = plan.outH;
          out.getContext('2d')!.drawImage(canvas, plan.crop.x, plan.crop.y, plan.crop.w, plan.crop.h, 0, 0, plan.outW, plan.outH);
          const blob = await new Promise<Blob | null>(res => out.toBlob(res, 'image/png'));
          if (blob) {
            const st2 = useStore.getState();
            let suggestedPrompt: string | undefined;
            try { suggestedPrompt = passPrompt(buildManifest({ project: st2.project, shot, ground: st2.ground, baseSource: 'primitive' })).positive; } catch { /* the picture is still saved */ }
            const id = nanoid(8);
            await savePicture({ id, label: shot.label + (shot.id.includes('@') ? ` · ${shot.id.split('@')[1]}` : ''), createdAt: new Date().toISOString(), shot, width: plan.outW, height: plan.outH, layers: ['base'], repairs: [], suggestedPrompt }, { base: blob });
            made.push(id);
          }
        }
      } finally {
        camera.position.copy(before.pos); camera.fov = before.fov; camera.updateProjectionMatrix();
        if (c && before.target) { c.target.copy(before.target); c.update(); }
        useStore.setState({ showLabels: before.showLabels, showGrid: before.showGrid, showZones: before.showZones, selection: before.selection, scrub: before.scrub, pictureJob: null, pictureBusy: null, ...(made.length ? { studioOpen: true, studioPick: made[0] } : {}) });
        running.current = false;
      }
    })();
  }, [job, gl, camera, controls]);
  return null;
}

type ViewChoice = 'current' | 'above' | 'orbit';
type LightChoice = 'shown' | LightSetting | 'all';
export function CreatePicture() {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<ViewChoice>('above');
  const [light, setLight] = useState<LightChoice>('shown');
  const [shape, setShape] = useState<Orientation>('landscape');
  const busy = useStore(s => s.pictureBusy);
  const models = useStore(s => s.plantModels3d);
  const studio = useStore(s => s.studioOpen);

  const create = () => {
    const st = useStore.getState(), when = { date: st.scrub.date, minutes: st.scrub.minutes }, b = sceneBounds(st.project);
    let shots: Shot[];
    if (view === 'orbit') shots = orbitShots(b, when, { orientation: shape });
    else if (view === 'current' && st.cam3d) {
      const [px, py, pz] = st.cam3d.pos, [tx, ty, tz] = st.cam3d.target, e = worldToPlan(px, py, pz), t = worldToPlan(tx, ty, tz);
      shots = [{ id: `view-${shape}`, label: 'This view', kind: 'standing', ...frameSize(shape), when, pose: lookAt({ x: e.x, y: e.y, z: py }, { x: t.x, y: t.y, z: ty }, 45) }];
    } else shots = [aerialShot(b, when, { orientation: shape })];
    if (light !== 'shown') shots = shots.flatMap(s => (light === 'all' ? (['morning', 'midday', 'evening'] as LightSetting[]) : [light]).map(l => withLight(s, l, st.project.settings)));
    useStore.setState({ pictureJob: { shots, n: (st.pictureJob?.n ?? 0) + 1 } });
    setOpen(false);
  };
  const count = (view === 'orbit' ? 8 : 1) * (light === 'all' ? 3 : 1);
  return (
    <div className="picture3d">
      <div className="btns">
        <button data-testid="open-studio" onClick={() => useStore.setState({ studioOpen: true })}>Pictures</button>
        <button className="primary" data-testid="create-picture" disabled={!!busy} onClick={() => setOpen(!open)}>{busy ?? 'Create a Picture'}</button>
      </div>
      {studio && <PictureStudio onClose={() => useStore.setState({ studioOpen: false })} />}
      {open && !busy && (
        <div className="card picture3d-panel" data-testid="create-picture-panel">
          <Row label="View">
            <select value={view} onChange={e => setView(e.target.value as ViewChoice)} data-testid="picture-view">
              <option value="above">From above</option><option value="orbit">Orbit (8 pictures)</option><option value="current">This view</option>
            </select>
          </Row>
          <Row label="Light">
            <select value={light} onChange={e => setLight(e.target.value as LightChoice)} data-testid="picture-light">
              <option value="shown">As shown now</option>
              {(Object.keys(LIGHT_LABEL) as LightSetting[]).map(l => <option key={l} value={l}>{LIGHT_LABEL[l]}</option>)}
              <option value="all">All three</option>
            </select>
          </Row>
          <Row label="Shape">
            <select value={shape} onChange={e => setShape(e.target.value as Orientation)} data-testid="picture-shape">
              <option value="landscape">Landscape</option><option value="portrait">Portrait</option><option value="square">Square</option>
            </select>
          </Row>
          <div className="note">Morning is an hour after sunrise, evening an hour before sunset, on the Sun tab’s date. {models ? 'Plant models are on.' : 'Plant models are off (Layers → 3D view): trees are simple shapes.'}</div>
          <div className="btns"><button onClick={() => setOpen(false)}>Cancel</button><button className="primary" data-testid="picture-go" onClick={create}>{count > 1 ? `Create ${count} pictures` : 'Create'}</button></div>
        </div>
      )}
    </div>
  );
}
