// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Plant models in the 3D view (Layers → 3D view → Plant models): every tree the plant library has a model for is drawn as that model, at the plan's position and canopy width. The plan's simple tree shape stays in
// place underneath, invisible, so selecting, dragging and shadows work exactly as before.
import { useEffect, useMemo } from 'react';
import { useThree } from '@react-three/fiber';
import type { Project } from '../types';
import type { Ground } from '../lib/ground';
import { RENDER_DEFAULTS } from '../lib/render/config';
import { useSplatLibrary } from './splatLibrary';
import { buildSplatScene } from '../lib/render/splat/scene';
import { releaseSplatObject, sparkFor, splatObject } from '../lib/render/splat/spark.three';

export function SplatPlants({ project, ground }: { project: Project; ground: Ground | null }) {
  const gl = useThree(s => s.gl);
  const lib = useSplatLibrary();
  const spark = useMemo(() => sparkFor(gl), [gl]);
  const baseUrl = RENDER_DEFAULTS.splat.libraryUrl.replace(/[^/]*$/, '');
  const scene = useMemo(() => buildSplatScene(project, lib, ground, { skip3dHidden: true, vines: false, uniform: true }), [project, lib, ground]);
  const meshes = useMemo(() => scene.placements.map(p => splatObject(p, baseUrl)), [scene, baseUrl]);
  useEffect(() => () => { for (const m of meshes) releaseSplatObject(m); }, [meshes]);
  useEffect(() => { if (import.meta.env.DEV) (window as unknown as Record<string, unknown>).__splat = { meshes, spark, scene, lib }; }, [meshes, spark, scene, lib]);
  return (
    <>
      <primitive object={spark} />
      {meshes.map(m => <primitive key={m.name} object={m} />)}
    </>
  );
}
