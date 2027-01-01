import * as THREE from 'three';

// Procedural surface detail for the 3D line. The Blender export has no UVs and
// no textures, so every colour is flat; here one tileable 3D noise is computed
// at load and sampled by position, which needs no UVs and no image files.
// Two texture reads per pixel, so plant PCs and TVs can keep up.

export type SurfaceKind = 'paint' | 'steel' | 'concrete' | 'cast' | 'wall' | 'wood' | 'cloth';

// stain: broad light/dark patches, grain: fine speckle, bump: relief in the
// light, rough: uneven shine, scale: fine pattern repeats per metre (per axis,
// so unequal values brush the pattern), grime: dust on the lowest half metre,
// joints: metres between floor saw cuts (0 = none).
interface Look {
  stain: number; grain: number; bump: number; rough: number;
  scale: [number, number, number]; grime: number; joints: number;
}
const LOOKS: Record<SurfaceKind, Look> = {
  paint: { stain: 0.2, grain: 0.1, bump: 0.1, rough: 0.35, scale: [3, 3, 3], grime: 0.55, joints: 0 },
  steel: { stain: 0.2, grain: 0.45, bump: 0.14, rough: 0.5, scale: [0.7, 9, 9], grime: 0.3, joints: 0 },
  concrete: { stain: 0.55, grain: 0.5, bump: 0.22, rough: 0.5, scale: [2.2, 2.2, 2.2], grime: 0, joints: 4 },
  cast: { stain: 0.35, grain: 0.6, bump: 0.5, rough: 0.4, scale: [7, 7, 7], grime: 0, joints: 0 },
  wall: { stain: 0.3, grain: 0.2, bump: 0.12, rough: 0.2, scale: [1.6, 1.6, 1.6], grime: 0.5, joints: 0 },
  wood: { stain: 0.4, grain: 0.8, bump: 0.3, rough: 0.2, scale: [0.8, 8, 8], grime: 0.3, joints: 0 },
  cloth: { stain: 0.15, grain: 0.3, bump: 0.25, rough: 0.1, scale: [9, 9, 9], grime: 0, joints: 0 },
};

// Which look a material of the Blender file gets; null leaves it alone.
export function surfaceKind(m: { name: string; metalness: number; transparent: boolean }): SurfaceKind | null {
  if (m.transparent || /eye|iris/i.test(m.name)) return null;
  if (/avatar|rex_/i.test(m.name)) return 'cloth';
  if (/jalan|Material\.(028|044)$/i.test(m.name)) return 'concrete';
  if (/block|bc after/i.test(m.name)) return 'cast';
  if (/Material\.023$|deck/.test(m.name)) return 'wood';
  if (/steel|metal/i.test(m.name) || m.metalness > 0.9) return 'steel';
  return 'paint';
}

// size³ RGBA: R = height, GBA = its gradient. Value noise, three octaves, on a
// lattice that wraps, so the texture tiles without a seam.
export function noiseVolume(size = 64, cells = 4): Uint8Array {
  const h = new Float32Array(size ** 3);
  let seed = 7;
  const rand = () => { // mulberry32: the same plant on every screen
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let o = 0, n = cells, amp = 0.57; o < 3; o++, n *= 2, amp /= 2) {
    const lat = Float32Array.from({ length: n ** 3 }, rand);
    // per texel: the two lattice planes around it and the smooth blend
    const ax = Array.from({ length: size }, (_, i) => {
      const x = (i / size) * n;
      const c = Math.floor(x);
      const f = x - c;
      return [c, (c + 1) % n, f * f * (3 - 2 * f)];
    });
    let k = 0;
    for (const [z0, z1, fz] of ax) for (const [y0, y1, fy] of ax) {
      const a = (z0 * n + y0) * n, b = (z0 * n + y1) * n, c = (z1 * n + y0) * n, d = (z1 * n + y1) * n;
      for (const [x0, x1, fx] of ax) {
        const row = (r: number) => lat[r + x0] + (lat[r + x1] - lat[r + x0]) * fx;
        const near = row(a) + (row(b) - row(a)) * fy;
        h[k++] += amp * (near + (row(c) + (row(d) - row(c)) * fy - near) * fz);
      }
    }
  }
  const out = new Uint8Array(size ** 3 * 4);
  const at = (x: number, y: number, z: number) =>
    h[(((z + size) % size) * size + ((y + size) % size)) * size + ((x + size) % size)];
  const byte = (v: number) => Math.round(Math.min(Math.max(v, 0), 1) * 255);
  let k = 0;
  for (let z = 0; z < size; z++) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    out[k++] = byte(at(x, y, z));
    out[k++] = byte(0.5 + 4 * (at(x + 1, y, z) - at(x - 1, y, z)));
    out[k++] = byte(0.5 + 4 * (at(x, y + 1, z) - at(x, y - 1, z)));
    out[k++] = byte(0.5 + 4 * (at(x, y, z + 1) - at(x, y, z - 1)));
  }
  return out;
}

const VERT_HEAD = /* glsl */ `
varying vec3 vSurf;
varying vec3 vSurfWorld;
uniform float uWorld;
`;
// The rest-pose position in metres: the pattern stays on a part that moves, and
// on an operator who bends. The building samples the world, so panels line up.
const VERT = /* glsl */ `
vSurfWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSurf = mix(position * vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz)), vSurfWorld, uWorld);
`;
const FRAG_HEAD = /* glsl */ `
varying vec3 vSurf;
varying vec3 vSurfWorld;
uniform mediump sampler3D uNoise;
uniform vec4 uLook; // stain, grain, bump, rough
uniform vec3 uScale;
uniform float uGrime;
uniform float uJoints;
`;
const FRAG_COLOR = /* glsl */ `
vec4 sBroad = texture(uNoise, vSurf * 0.19);
vec4 sFine = texture(uNoise, vSurf * uScale + sBroad.gba * 0.9); // bent by the broad noise, so the repeat does not show
float sPatch = sBroad.r - 0.5;
float sSpeck = sFine.r - 0.5;
diffuseColor.rgb *= max(0.0, 1.0 + uLook.x * 2.0 * sPatch + uLook.y * sSpeck);
float sDust = uGrime * smoothstep(0.9, 0.0, vSurfWorld.y + sPatch * 1.5) * smoothstep(0.3, 0.7, sFine.r + sPatch);
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.085, 0.07), sDust);
if (uJoints > 0.0) {
  vec2 cell = 0.5 * uJoints - abs(fract(vSurfWorld.xz / uJoints) - 0.5) * uJoints; // metres to the nearest cut
  vec2 px = fwidth(vSurfWorld.xz) + 1e-4;
  vec2 cut = smoothstep(vec2(0.012) + px, vec2(0.0), cell) * min(vec2(1.0), 0.024 / px);
  diffuseColor.rgb *= 1.0 - 0.6 * max(cut.x, cut.y);
}
`;
const FRAG_ROUGH = /* glsl */ `
roughnessFactor = clamp(roughnessFactor * (1.0 + uLook.w * (2.0 * sPatch + sSpeck)) + 0.4 * sDust, 0.05, 1.0);
`;
// ponytail: the gradient is read as if object axes were world axes; on a turned
// part the relief is lit from a slightly wrong side, which noise does not show.
const FRAG_NORMAL = /* glsl */ `
vec3 sGrad = (viewMatrix * vec4(sFine.gba * 2.0 - 1.0, 0.0)).xyz;
normal = normalize(normal - uLook.z * (sGrad - dot(sGrad, normal) * normal));
`;

export function createSurfaces() {
  const size = 64;
  const noise = new THREE.Data3DTexture(noiseVolume(size), size, size, size);
  noise.format = THREE.RGBAFormat;
  noise.wrapS = noise.wrapT = noise.wrapR = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipmapLinearFilter; // fades the grain out with distance, so it cannot shimmer
  noise.generateMipmaps = true;
  noise.needsUpdate = true;

  // `world`: sample by world position (walls, floor) instead of the part's own.
  const apply = <M extends THREE.Material>(mat: M, kind: SurfaceKind, world = false): M => {
    const l = LOOKS[kind];
    const uniforms = {
      uNoise: { value: noise },
      uLook: { value: new THREE.Vector4(l.stain, l.grain, l.bump, l.rough) },
      uScale: { value: new THREE.Vector3(...l.scale) },
      uGrime: { value: l.grime },
      uJoints: { value: l.joints },
      uWorld: { value: world ? 1 : 0 },
    };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = (VERT_HEAD + shader.vertexShader)
        .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT}`);
      shader.fragmentShader = (FRAG_HEAD + shader.fragmentShader)
        .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_COLOR}`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${FRAG_NORMAL}`);
    };
    mat.customProgramCacheKey = () => 'surface-noise'; // one program; the looks differ by uniforms only
    return mat;
  };

  // Every material under `root`, by the name it has in the Blender file.
  const applyModel = (root: THREE.Object3D) => root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of [o.material].flat() as THREE.MeshStandardMaterial[]) {
      const kind = surfaceKind(m);
      if (kind) apply(m, kind);
    }
  });

  return { apply, applyModel, dispose: () => noise.dispose() };
}
