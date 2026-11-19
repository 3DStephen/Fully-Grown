// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Drawing plant models in the 3D view with Spark (@sparkjsdev/spark), a Gaussian-splat renderer for three.js.
// Each model file is loaded once and shared by every plant that uses it; a plant is one SplatMesh carrying its
// placement. Not imported by lib/render/index.ts: only the 3D view needs three.js and Spark.
import * as THREE from 'three';
import { PackedSplats, SparkRenderer, SplatMesh } from '@sparkjsdev/spark';
import type { SplatPlacement } from './library';

const sources = new Map<string, PackedSplats>();
/** The splats of one file (cached for the session). */
export function splatSource(url: string): PackedSplats {
  let s = sources.get(url);
  if (!s) { s = new PackedSplats({ url, fileName: url.split('/').pop() }); sources.set(url, s); }
  return s;
}
export function forgetSplatSources() { for (const s of sources.values()) s.dispose(); sources.clear(); }

/** One plant. Placements must be uniform (same scale across and up: scene option `uniform`): shared model files
 *  cannot be stretched in Spark without its heavier "ext" splat format.
 * `baseUrl` is the folder library.json sits in. The mesh lives in the plan frame (put it inside the 3D
 *  view's plan group). */
export function splatObject(p: SplatPlacement, baseUrl: string): SplatMesh {
  const mesh = new SplatMesh({ packedSplats: splatSource(baseUrl + p.file) });
  new THREE.Matrix4().fromArray(p.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
  mesh.name = `plant-model:${p.targetId}`;
  mesh.userData.renderId = p.targetId;
  mesh.raycast = () => {};   // clicks go to the plan's own (invisible) tree shape underneath
  return mesh;
}

/** Remove a plant's mesh without unloading the model file its copies share. */
export function releaseSplatObject(mesh: SplatMesh) { mesh.splats = undefined; mesh.packedSplats = undefined; mesh.dispose(); }

/** The object that actually draws all splats; one per WebGL renderer, added to the scene once. */
export function sparkFor(renderer: THREE.WebGLRenderer): SparkRenderer {
  return new SparkRenderer({ renderer });
}
