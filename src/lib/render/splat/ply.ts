// Copyright 2026 Stephen Phillips. Licensed under the PolyForm Noncommercial License 1.0.0 (see LICENSE).
// Gaussian-splat .ply files (the format 3D Gaussian Splatting tools write and TripoSplat downloads): read and write.
// A splat is a soft, colored, stretched blob: a center, three radii, a rotation, a color and an opacity. The file
// stores radii as logarithms, opacity before a sigmoid and color as a "spherical harmonics" base term; this module
// converts to plain values on the way in and back on the way out. View-dependent color (f_rest_*) is dropped.
export interface SplatCloud {
  count: number;
  /** x, y, z per splat, in the file's own units and axes. */
  pos: Float32Array;
  /** Radii along the splat's own axes (same units as pos). */
  scale: Float32Array;
  /** Rotation as a unit quaternion w, x, y, z. */
  rot: Float32Array;
  /** r, g, b in 0-1. */
  color: Float32Array;
  /** 0-1. */
  opacity: Float32Array;
}

const SH_C0 = 0.28209479177387814;
const SIZES: Record<string, number> = { char: 1, uchar: 1, int8: 1, uint8: 1, short: 2, ushort: 2, int16: 2, uint16: 2, int: 4, uint: 4, int32: 4, uint32: 4, float: 4, float32: 4, double: 8, float64: 8 };
type Reader = (v: DataView, o: number) => number;
const READERS: Record<string, Reader> = {
  char: (v, o) => v.getInt8(o), int8: (v, o) => v.getInt8(o), uchar: (v, o) => v.getUint8(o), uint8: (v, o) => v.getUint8(o),
  short: (v, o) => v.getInt16(o, true), int16: (v, o) => v.getInt16(o, true), ushort: (v, o) => v.getUint16(o, true), uint16: (v, o) => v.getUint16(o, true),
  int: (v, o) => v.getInt32(o, true), int32: (v, o) => v.getInt32(o, true), uint: (v, o) => v.getUint32(o, true), uint32: (v, o) => v.getUint32(o, true),
  float: (v, o) => v.getFloat32(o, true), float32: (v, o) => v.getFloat32(o, true), double: (v, o) => v.getFloat64(o, true), float64: (v, o) => v.getFloat64(o, true),
};

export function emptyCloud(count: number): SplatCloud {
  return { count, pos: new Float32Array(count * 3), scale: new Float32Array(count * 3), rot: new Float32Array(count * 4), color: new Float32Array(count * 3), opacity: new Float32Array(count) };
}

/** Read a binary little-endian splat .ply. Throws with a plain message when the file is something else. */
export function parsePly(bytes: Uint8Array): SplatCloud {
  const END = 'end_header\n';
  let headerEnd = -1;
  const limit = Math.min(bytes.length, 65536);
  for (let i = 0; i + END.length <= limit; i++) {
    let ok = true;
    for (let k = 0; k < END.length; k++) if (bytes[i + k] !== END.charCodeAt(k)) { ok = false; break; }
    if (ok) { headerEnd = i + END.length; break; }
  }
  if (headerEnd < 0 || bytes[0] !== 0x70 || bytes[1] !== 0x6c || bytes[2] !== 0x79) throw new Error('Not a .ply file.');
  const header = new TextDecoder().decode(bytes.subarray(0, headerEnd)).split(/\r?\n/);
  if (!header.some(l => l.trim() === 'format binary_little_endian 1.0')) throw new Error('Only binary little-endian .ply files are supported.');
  let count = 0, inVertex = false, stride = 0;
  const props = new Map<string, { offset: number; read: Reader }>();
  for (const line of header) {
    const t = line.trim().split(/\s+/);
    if (t[0] === 'element') { inVertex = t[1] === 'vertex'; if (inVertex) count = Number(t[2]); }
    else if (t[0] === 'property' && inVertex) {
      if (t[1] === 'list' || !SIZES[t[1]]) throw new Error(`Unsupported .ply property type: ${t[1]}`);
      props.set(t[2], { offset: stride, read: READERS[t[1]] }); stride += SIZES[t[1]];
    }
  }
  if (!count || !props.has('x') || !props.has('y') || !props.has('z')) throw new Error('This .ply has no points.');
  if (headerEnd + count * stride > bytes.length) throw new Error('This .ply is cut short.');
  const view = new DataView(bytes.buffer, bytes.byteOffset + headerEnd, count * stride);
  const get = (name: string) => props.get(name);
  const P = ['x', 'y', 'z'].map(n => get(n)!), S = [0, 1, 2].map(i => get(`scale_${i}`)), R = [0, 1, 2, 3].map(i => get(`rot_${i}`));
  const C = [0, 1, 2].map(i => get(`f_dc_${i}`)), RGB = ['red', 'green', 'blue'].map(n => get(n)), O = get('opacity');
  const out = emptyCloud(count);
  for (let i = 0; i < count; i++) {
    const b = i * stride;
    for (let k = 0; k < 3; k++) {
      out.pos[i * 3 + k] = P[k].read(view, b + P[k].offset);
      out.scale[i * 3 + k] = S[k] ? Math.exp(S[k]!.read(view, b + S[k]!.offset)) : 0.01;
      out.color[i * 3 + k] = C[k] ? Math.min(1, Math.max(0, 0.5 + SH_C0 * C[k]!.read(view, b + C[k]!.offset))) : RGB[k] ? RGB[k]!.read(view, b + RGB[k]!.offset) / 255 : 0.5;
    }
    let n = 0;
    for (let k = 0; k < 4; k++) { const q = R[k] ? R[k]!.read(view, b + R[k]!.offset) : k === 0 ? 1 : 0; out.rot[i * 4 + k] = q; n += q * q; }
    n = Math.sqrt(n) || 1;
    for (let k = 0; k < 4; k++) out.rot[i * 4 + k] /= n;
    out.opacity[i] = O ? 1 / (1 + Math.exp(-O.read(view, b + O.offset))) : 1;
  }
  return out;
}

/** Write the standard splat .ply (the layout every splat viewer reads). */
export function writePly(c: SplatCloud): Uint8Array {
  const names = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
  const header = new TextEncoder().encode(`ply\nformat binary_little_endian 1.0\nelement vertex ${c.count}\n${names.map(n => `property float ${n}`).join('\n')}\nend_header\n`);
  const stride = names.length * 4, out = new Uint8Array(header.length + c.count * stride);
  out.set(header);
  const v = new DataView(out.buffer, header.length);
  for (let i = 0; i < c.count; i++) {
    let o = i * stride;
    const put = (x: number) => { v.setFloat32(o, x, true); o += 4; };
    for (let k = 0; k < 3; k++) put(c.pos[i * 3 + k]);
    put(0); put(0); put(0);
    for (let k = 0; k < 3; k++) put((c.color[i * 3 + k] - 0.5) / SH_C0);
    const a = Math.min(0.9999, Math.max(0.0001, c.opacity[i]));
    put(Math.log(a / (1 - a)));
    for (let k = 0; k < 3; k++) put(Math.log(Math.max(1e-7, c.scale[i * 3 + k])));
    for (let k = 0; k < 4; k++) put(c.rot[i * 4 + k]);
  }
  return out;
}

/** A copy holding only the splats whose index passes `keep`. */
export function filterCloud(c: SplatCloud, keep: (i: number) => boolean): SplatCloud {
  const idx: number[] = [];
  for (let i = 0; i < c.count; i++) if (keep(i)) idx.push(i);
  const out = emptyCloud(idx.length);
  idx.forEach((s, d) => {
    out.pos.set(c.pos.subarray(s * 3, s * 3 + 3), d * 3); out.scale.set(c.scale.subarray(s * 3, s * 3 + 3), d * 3);
    out.rot.set(c.rot.subarray(s * 4, s * 4 + 4), d * 4); out.color.set(c.color.subarray(s * 3, s * 3 + 3), d * 3); out.opacity[d] = c.opacity[s];
  });
  return out;
}
