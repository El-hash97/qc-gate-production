'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ViewGizmo, viewPose, type ViewAxis } from './ViewGizmo';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import {
  BLOCK_SIZE, BLOCK_URL, FORKLIFT_HOME, MODEL_LIFT, MODEL_SCALE, MODEL_SPLIT_URL, MODEL_URL, NG_PALLET_TOP, STATIONS, TRUCK_DOCK,
  ANIM_FPS, PALLET_DECK, PALLET_SIZE, REPAIR_BATCH, REPAIR_PALLET, REWORK_PALLET, REWORK_PALLET_TOP, SEGMENTS,
  stationHold, type Counts, type StationId,
} from '@/utils/finishingFlow';
import {
  FORK_AHEAD, FORK_FLOOR_Y, HOME_HEADING, TRUCK_BED_Y, createSim, dispatchRepair, repairWaiting, sprayed, step,
  type BlockColor, type Sim,
} from '@/utils/finishingSim';
import { createStationAnim, type StationClip } from './stationAnim';
import { stationDetail } from '@/utils/stationDetails';
import { WORKFLOW_CARDS, cardRows } from '@/utils/workflowCards';
import { createWorkflowBoards } from './workflowBoards';
import { createSurfaces } from './surfaceNoise';
import { createPostFx } from './postFx';
import { WHEEL_R, loadProp, makeForklift } from './scultaModels';
import { createPins, createTags } from './stationPins';
import { PINS, type PinId } from '@/utils/stationPinData';
import type { Theme } from '@/hooks/useTheme';
import type { LineStop } from '@/lib/types';
import { stopsAt } from '@/utils/lineStop';
import { stopLevel } from '@/utils/stopHistory';
import { withBase } from '@/utils/basePath';

const BLOCK_COLORS: Record<BlockColor, number> = {
  raw: 0x9ca3af, ok: 0x22c55e, repair: 0xf59e0b, ng: 0xdc2626,
};
const SCENE_BG: Record<Theme, number> = { dark: 0x0f1117, light: 0xf3f4f6 };
const FLOOR: Record<Theme, number> = { dark: 0x2e3346, light: 0xc9ccd3 };
const WALL: Record<Theme, number> = { dark: 0x4b5270, light: 0xe5e7eb };
const PLINTH: Record<Theme, number> = { dark: 0x262a38, light: 0x9ca3af };

// The building around the layout (metres, scene axes). The floor fills it; the
// camera stays inside it. The truck gate is in the west wall, in line with the dock.
// h = wall height: kept low (half the 12 m hall) so the line shows over them.
const ROOM = { x0: -19, x1: 21, z0: -6, z1: 44, h: 6, t: 0.3 };
// Camera start/fly height, independent of the (low) walls.
const CAM_Y = 11.5;
const GATE = { z: TRUCK_DOCK[1], w: 4.4, h: 4.6 };

// Four walls with a concrete plinth, and a truck gate (steel frame, rolled-up
// shutter) cut into the west wall.
function makeRoom() {
  const g = new THREE.Group();
  const wall = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const plinth = new THREE.MeshStandardMaterial({ roughness: 1 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.6 });
  const shutter = new THREE.MeshStandardMaterial({ color: 0x6b7280, metalness: 0.5, roughness: 0.5 });
  const box = (sx: number, sy: number, sz: number, x: number, y: number, z: number, m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m);
    mesh.position.set(x, y, z);
    g.add(mesh);
  };
  const { x0, x1, z0, z1, h, t } = ROOM;
  const PH = 1.2; // plinth height
  // a wall run along x (at z) or along z (at x) from a to b: plinth below, panel above;
  // `from` lifts the run off the floor (the lintel over the gate)
  const runX = (z: number, a: number, b: number) => {
    box(b - a, PH, t + 0.06, (a + b) / 2, PH / 2, z, plinth);
    box(b - a, h - PH, t, (a + b) / 2, PH + (h - PH) / 2, z, wall);
  };
  const runZ = (x: number, a: number, b: number, from = 0) => {
    if (from < PH) box(t + 0.06, PH - from, b - a, x, from + (PH - from) / 2, (a + b) / 2, plinth);
    const y = Math.max(PH, from);
    box(t, h - y, b - a, x, y + (h - y) / 2, (a + b) / 2, wall);
  };
  runX(z0, x0 - t / 2, x1 + t / 2);
  runX(z1, x0 - t / 2, x1 + t / 2);
  runZ(x1, z0, z1);
  const g0 = GATE.z - GATE.w / 2;
  const g1 = GATE.z + GATE.w / 2;
  runZ(x0, z0, g0);
  runZ(x0, g1, z1);
  runZ(x0, g0, g1, GATE.h);
  // gate frame: two posts and a header, proud of the wall on both faces
  for (const z of [g0 - 0.1, g1 + 0.1]) box(t + 0.2, GATE.h, 0.2, x0, GATE.h / 2, z, steel);
  box(t + 0.2, 0.2, GATE.w + 0.4, x0, GATE.h + 0.1, GATE.z, steel);
  // rolled-up shutter drum on the inside face, above the header
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, GATE.w + 0.2, 20), shutter);
  drum.rotation.x = Math.PI / 2;
  drum.position.set(x0 + t / 2 + 0.4, GATE.h + 0.55, GATE.z);
  g.add(drum);
  // yellow-black hazard stripes on the floor across the gateway
  for (let i = 0; i < 6; i++) {
    box(0.6, 0.01, GATE.w / 6, x0 + 0.5, 0.005, g0 + (i + 0.5) * (GATE.w / 6), i % 2 ? plinth : steel);
  }
  return { group: g, wall, plinth, steel, shutter };
}

interface Props {
  counts: Counts;
  running: boolean;
  theme: Theme;
  // called when a station's name tag that has a detail card is clicked
  onSelectStation?: (id: StationId) => void;
  // live "a block is in this station segment" flags, reported when they change
  onBusyChange?: (busy: boolean[]) => void;
  // fly the camera to this station; a new `n` flies again to the same one
  focus?: { id: StationId; n: number };
  // callout pins switched on (all of them when omitted)
  pins?: readonly PinId[];
  // station name tags
  labels?: boolean;
  // AV line stop at a station going on now: the line halts there
  lineStop?: LineStop | null;
  // the last 30 days of line stops (archived shifts + this one): a station's
  // board shows its latest one and is clickable when it has any
  lineStops?: LineStop[];
  // line stops per station in the shift running now: 3+ turns the machine
  // orange, 10+ red, and it blinks
  stopCounts?: Record<string, number>;
  // a station's board was clicked (only boards that carry a line stop)
  onSelectLineStops?: (id: StationId) => void;
}


// Plastic pallet: slatted deck on nine feet and three runners, deck top at
// `top`, `w` along x by `d` across. Red 1.2 x 1.0 m for the NG blocks, yellow
// 1.6 x 1.25 m for the repair blocks (3 x 3).
function makePallet(
  { color, edge, w, d, top }: { color: number; edge: number; w: number; d: number; top: number },
): THREE.Group {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color, roughness: 0.7 });
  const dark = new THREE.MeshStandardMaterial({ color: edge, roughness: 0.8 });
  const box = (size: [number, number, number], pos: [number, number, number], m: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), m);
    mesh.position.set(...pos);
    g.add(mesh);
  };
  // three runners on the floor, nine feet, five deck slats with gaps
  const fx = w / 2 - 0.07;
  const fz = d / 2 - 0.07;
  for (const z of [-fz, 0, fz]) box([w, 0.03, 0.1], [0, 0.015, z], dark);
  for (const x of [-fx, 0, fx]) {
    for (const z of [-fz, 0, fz]) box([0.14, top - 0.06, 0.14], [x, 0.03 + (top - 0.06) / 2, z], red);
  }
  const slat = d / 6.25;
  for (let i = 0; i < 5; i++) box([w, 0.03, slat], [0, top - 0.015, -d / 2 + slat / 2 + i * (d - slat) / 4], red);
  return g;
}

export default function FinishingLine3D({
  counts, running, theme, onSelectStation, onBusyChange, focus, pins, labels = true, lineStop = null,
  lineStops, stopCounts, onSelectLineStops,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const select = useRef(onSelectStation);
  select.current = onSelectStation;
  const stopsClicked = useRef(onSelectLineStops);
  stopsClicked.current = onSelectLineStops;
  const busyChanged = useRef(onBusyChange);
  busyChanged.current = onBusyChange;
  const flyTo = useRef<(id: StationId) => void>(() => {});
  const flyView = useRef<(axis: ViewAxis) => void>(() => {});
  const gizmo = useRef<((q: THREE.Quaternion) => void) | null>(null);
  const bindGizmo = useCallback((update: ((q: THREE.Quaternion) => void) | null) => { gizmo.current = update; }, []);
  // Read by the render loop, so a 3 s poll updates these without rebuilding the scene.
  const shownPins = new Set<PinId>(pins ?? PINS.map((p) => p.id));
  const station = lineStop?.station;
  const hold = useMemo(() => (station ? stationHold(station) : null), [station]);
  const live = useRef({ counts, running, pins: shownPins, labels, lineStop, hold, lineStops, stopCounts });
  live.current = { counts, running, pins: shownPins, labels, lineStop, hold, lineStops, stopCounts };
  const applyTheme = useRef<(t: Theme) => void>(() => {});
  const [noWebGL, setNoWebGL] = useState(false);
  // repair blocks on the yellow pallet at QC Gate 2 (0 while the forklift is out)
  const [waitingRepair, setRepairWaiting] = useState(0);
  const simRef = useRef<Sim | null>(null);

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let renderer: THREE.WebGLRenderer;
    const post = createPostFx();
    try {
      renderer = new THREE.WebGLRenderer({ antialias: post.antialias });
    } catch {
      // Old plant PCs/TVs without WebGL: keep the page (and its count tiles) alive.
      setNoWebGL(true);
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
    // Looks down the line from the Baritori end, like the reference video,
    // from high in the building's corner.
    camera.position.set(-17, CAM_Y, 2);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(-1, 0, 17);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.2;
    controls.minDistance = 6;
    controls.maxDistance = 80;
    controls.update();
    // What the camera orbits stays inside the building. The building has no
    // roof, so the camera itself may rise above the walls and zoom out past
    // them — but outside the walls only from above (see the frame loop).
    const roomMin = new THREE.Vector3(ROOM.x0 + 0.6, 1, ROOM.z0 + 0.6);
    const roomMax = new THREE.Vector3(ROOM.x1 - 0.6, CAM_Y, ROOM.z1 - 0.6);
    // Camera flight to a station: same viewing direction, 12 m out; grabbing
    // the camera cancels it.
    let fly: { target: THREE.Vector3; pos: THREE.Vector3 } | null = null;
    flyTo.current = (id) => {
      const s = STATIONS.find((st) => st.id === id);
      if (!s) return;
      const target = new THREE.Vector3(s.pos[0], 1, s.pos[1]);
      const dir = camera.position.clone().sub(controls.target).normalize();
      fly = { target, pos: target.clone().addScaledVector(dir, 12).clamp(roomMin, roomMax) };
    };
    // the view gizmo: axis views of the whole hall, or back to the start view
    const home = { target: controls.target.clone(), pos: camera.position.clone() };
    const hall = new THREE.Vector3((ROOM.x0 + ROOM.x1) / 2, 0, (ROOM.z0 + ROOM.z1) / 2);
    flyView.current = (axis) => { fly = viewPose(axis, hall, home); };
    controls.addEventListener('start', () => { fly = null; });

    // Soft reflections of a generic room, so bare metal does not render black
    // (set on the metals only, in `shade`: cheaper than scene.environment).
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
    pmrem.dispose();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(ROOM.x1 - 6, 30, 33);
    sun.target.position.set(1, 0, 19);
    // ponytail: only the fixed plant casts, drawn once per model load; moving
    // parts cast nothing. Set autoUpdate (one more pass a frame) if they should.
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0012; // no normalBias: some faces of the Blender model are inside out
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 5, far: 70 });
    scene.add(sun, sun.target);
    const shade = (root: THREE.Object3D, cast: boolean) => {
      root.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const mats: THREE.MeshStandardMaterial[] = [o.material].flat();
        o.receiveShadow = true;
        o.castShadow = cast && !mats.some((m) => m.transparent);
        for (const m of mats) if (m.metalness > 0.5) Object.assign(m, { envMap: env.texture, envMapIntensity: 0.22 });
      });
      renderer.shadowMap.needsUpdate = true;
    };

    const surfaces = createSurfaces();
    const floorMat = surfaces.apply(new THREE.MeshStandardMaterial(), 'concrete', true);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.x1 - ROOM.x0, ROOM.z1 - ROOM.z0), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set((ROOM.x0 + ROOM.x1) / 2, -0.02, (ROOM.z0 + ROOM.z1) / 2);
    shade(floor, false);
    scene.add(floor);
    const room = makeRoom();
    for (const m of [room.wall, room.plinth]) surfaces.apply(m, 'wall', true);
    for (const m of [room.steel, room.shutter]) surfaces.apply(m, 'paint', true);
    scene.add(room.group);
    // columns, windows, pipes, doors, fire points and floor markings
    scene.add(loadProp('building', (root) => { surfaces.applyModel(root); shade(root, false); }));
    // workflow boards on the empty floor east of the line, Baritori end to Line Repair
    const boards = createWorkflowBoards(WORKFLOW_CARDS, 15.5, -3, 3.1);
    scene.add(boards.group);
    // Machines with 3+ (orange) or 10+ (red) line stops this shift get their
    // body tinted and blinking, and so does their board (see `machines` below).
    const HALO = { orange: 0xf97316, red: 0xdc2626 } as const;
    // click (not drag) on a board that carries a line stop opens the details;
    // the pointer shows it is clickable
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const stopBoardAt = (e: PointerEvent): StationId | null => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const hit = ray.intersectObjects(boards.faces.map((f) => f.face))[0];
      const id = boards.faces.find((f) => f.face === hit?.object)?.id ?? null;
      return id && stopsAt(live.current.lineStops, id).length > 0 ? id : null;
    };
    let down: [number, number] | null = null;
    const onDown = (e: PointerEvent) => { down = [e.clientX, e.clientY]; };
    const onUp = (e: PointerEvent) => {
      const moved = down ? Math.hypot(e.clientX - down[0], e.clientY - down[1]) : Infinity;
      down = null;
      const id = moved < 5 ? stopBoardAt(e) : null;
      if (id) stopsClicked.current?.(id);
    };
    const onMove = (e: PointerEvent) => { renderer.domElement.style.cursor = stopBoardAt(e) ? 'pointer' : ''; };
    renderer.domElement.addEventListener('pointerdown', onDown);
    renderer.domElement.addEventListener('pointerup', onUp);
    renderer.domElement.addEventListener('pointermove', onMove);
    let boardTheme: Theme = 'dark';

    // The plant layout exported from the user's Blender file.
    let disposed = false;
    // Plays the Blender timeline (operators, hoists, robot arm...).
    let mixer: THREE.AnimationMixer | null = null;
    // Clips owned by a station segment move with that station's block.
    let stations: ReturnType<typeof createStationAnim>[] = [];
    const draco = new DRACOLoader().setDecoderPath(withBase('/draco/'));
    // Per-machine copies of the plant geometry; each machine's materials are its own so one can be tinted.
    const machines: { id: string; mats: { m: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color }[] }[] = [];
    const tinted = new Map<string, string>();
    // the animated model's flat `Layout` gives way once the split plant is in
    let animated: THREE.Object3D | null = null;
    const hideFlat = () => {
      const flat = machines.length ? animated?.getObjectByName('Layout') : null;
      if (flat) flat.visible = false;
    };
    new GLTFLoader().setDRACOLoader(draco).load(MODEL_SPLIT_URL, (gltf) => {
      if (disposed) return;
      gltf.scene.scale.setScalar(MODEL_SCALE);
      gltf.scene.position.y = MODEL_LIFT;
      gltf.scene.traverse((obj) => {
        const id = obj.name.startsWith('MC_') ? obj.name.slice(3) : null;
        if (!id) return;
        const mats: (typeof machines)[number]['mats'] = [];
        obj.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          // keep the material's shape: a lone material must not become an array (no draw groups)
          const own = (m: THREE.MeshStandardMaterial) => {
            const c = m.clone();
            mats.push({ m: c, color: c.color.clone(), emissive: c.emissive.clone() });
            return c;
          };
          o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
        });
        machines.push({ id, mats });
      });
      surfaces.applyModel(gltf.scene); // after the clones above: clone() drops shader hooks
      shade(gltf.scene, true);
      scene.add(gltf.scene);
      hideFlat();
    });
    new GLTFLoader().setDRACOLoader(draco).load(MODEL_URL, (gltf) => {
      if (disposed) return;
      gltf.scene.scale.setScalar(MODEL_SCALE);
      gltf.scene.position.y = MODEL_LIFT;
      animated = gltf.scene;
      hideFlat();
      // skinned operators move outside their bind-pose bounds
      gltf.scene.traverse((obj) => {
        if (obj instanceof THREE.SkinnedMesh) obj.frustumCulled = false;
      });
      surfaces.applyModel(gltf.scene);
      shade(gltf.scene, false);
      scene.add(gltf.scene);
      // One clip per moving object on the Blender timeline. Station clips are
      // driven by the simulation (and hold still where no block passes);
      // operators away from the block path — no segment owns their rig — stay
      // frozen, and the remaining machines keep the shared loop length.
      if (gltf.animations.length) {
        mixer = new THREE.AnimationMixer(gltf.scene);
        const loop = Math.max(...gltf.animations.map((c) => c.duration));
        const m = mixer;
        stations = SEGMENTS.map((seg) => {
          const segSec = (seg.to - seg.from) / ANIM_FPS;
          const specs: StationClip[] = [];
          for (const n of seg.clips) {
            const clip = gltf.animations.find((c) => c.name === n);
            if (!clip) continue;
            const win = seg.remap?.[n];
            if (!win) {
              specs.push(clip);
              continue;
            }
            // replay the clip's recorded keyframe window across the segment
            const from = (win[0] - 1) / ANIM_FPS;
            const span = (win[1] - win[0]) / ANIM_FPS;
            specs.push({ clip, map: (t: number) => from + (t / segSec) * span });
          }
          return createStationAnim(m, specs, (seg.from - 1) / ANIM_FPS);
        });
        for (const clip of gltf.animations) {
          if (SEGMENTS.some((seg) => seg.clips.includes(clip.name))) continue;
          if (clip.name.startsWith('metarig')) continue;
          clip.duration = loop;
          mixer.clipAction(clip).play();
        }
      }
    });

    const ngPallet = makePallet({ color: 0xb91c1c, edge: 0x7f1d1d, w: 1.2, d: 1.0, top: NG_PALLET_TOP });
    const ngSpot = STATIONS.find((st) => st.id === 'ngBox')!.pos;
    ngPallet.position.set(ngSpot[0], 0, ngSpot[1]);
    scene.add(ngPallet);
    // Yellow repair pallets: one at QC Gate 2 (a spare stands in while one is
    // away), one on the forks while it carries a batch, one on the stand by
    // Grinding while it still holds repaired blocks.
    const yellow = () => makePallet({ color: 0xeab308, edge: 0xa16207, w: PALLET_SIZE[0], d: PALLET_SIZE[1], top: PALLET_DECK });
    const collectPallet = yellow();
    collectPallet.position.set(REPAIR_PALLET[0], 0, REPAIR_PALLET[1]);
    collectPallet.rotation.y = HOME_HEADING;
    const forkPallet = yellow();
    const reworkPallet = yellow();
    reworkPallet.position.set(REWORK_PALLET[0], REWORK_PALLET_TOP, REWORK_PALLET[1]);
    scene.add(collectPallet, forkPallet, reworkPallet);
    for (const p of [ngPallet, collectPallet, forkPallet, reworkPallet]) surfaces.applyModel(p);
    // Station name tags (glass, like the pins); one with a detail card opens it.
    const nameTags = createTags(mount, STATIONS, (id) => stationDetail(id) !== null, (id) => select.current?.(id));



    const forklift = makeForklift((root) => { surfaces.applyModel(root); shade(root, false); });
    forklift.group.rotation.y = Math.PI; // parked facing the stub end
    forklift.group.position.set(FORKLIFT_HOME[0], 0, FORKLIFT_HOME[1]);
    scene.add(forklift.group);
    // Past the gate the truck (and its load) is outside: cut away at the west wall.
    renderer.localClippingEnabled = true;
    const outside = [new THREE.Plane(new THREE.Vector3(1, 0, 0), -ROOM.x0)];
    // cab facing -x; origin = centre of the cargo floor at ground level
    const truck = loadProp('truck', (root) => {
      root.traverse((obj) => {
        if (obj instanceof THREE.Mesh) (obj.material as THREE.Material).clippingPlanes = outside;
      });
      surfaces.applyModel(root);
      shade(root, false);
    });
    truck.position.set(TRUCK_DOCK[0], 0, TRUCK_DOCK[1]);
    scene.add(truck);
    // doors, louvres, cabinets, ducts and bolts on the plain machine housings
    scene.add(loadProp('machine-details', (root) => { surfaces.applyModel(root); shade(root, true); }));

    const blockBoxGeo = new THREE.BoxGeometry(...BLOCK_SIZE);
    const blockMats = Object.fromEntries(
      Object.entries(BLOCK_COLORS).map(([k, c]) => [k, surfaces.apply(new THREE.MeshStandardMaterial({ color: c, clippingPlanes: outside }), 'cast')]),
    ) as Record<BlockColor, THREE.MeshStandardMaterial>;
    // out of the Spray Booth: black paint with a soft sheen, as the real block leaves it
    const paintedMat = surfaces.apply(new THREE.MeshStandardMaterial({ color: 0x1c1d21, metalness: 0.35, roughness: 0.42, clippingPlanes: outside }), 'cast');
    const blockMat = (b: Sim['blocks'][number]) => (sprayed(b) ? paintedMat : blockMats[b.color]);
    // The visible block is the user's BC 2TR mesh (asset/BC 2TR.stl). It is
    // re-seated onto the placeholder box's footprint [length, height, width]
    // in scene axes, so everything on top of it — the recorded track
    // quaternions, forklift forks, pallet stacks — keeps working. The box
    // stays in place until (or unless) the STL is ready.
    let blockGeo: THREE.BufferGeometry = blockBoxGeo;
    let blockStlGeo: THREE.BufferGeometry | null = null;
    new STLLoader().load(BLOCK_URL, (stlGeo) => {
      if (disposed) {
        stlGeo.dispose();
        return;
      }
      stlGeo.computeBoundingBox();
      const raw = new THREE.Vector3().subVectors(stlGeo.boundingBox!.max, stlGeo.boundingBox!.min);
      // Raw STL (Blender axes): length on z, height on y, width on x;
      // rotate the length onto scene x and sit it right side up (the 4
      // pocket holes on top), then stretch each axis to BLOCK_SIZE.
      stlGeo.center();
      stlGeo.rotateY(Math.PI / 2);
      stlGeo.rotateX(Math.PI);
      stlGeo.scale(BLOCK_SIZE[0] / raw.z, BLOCK_SIZE[1] / raw.y, BLOCK_SIZE[2] / raw.x);
      blockStlGeo = stlGeo;
      blockGeo = stlGeo;
      for (const m of meshes.values()) m.geometry = stlGeo;
    });
    const meshes = new Map<number, THREE.Mesh>();

    applyTheme.current = (t) => {
      scene.background = new THREE.Color(SCENE_BG[t]);
      floorMat.color.set(FLOOR[t]);
      room.wall.color.set(WALL[t]);
      room.plinth.color.set(PLINTH[t]);
      boardTheme = t;
      post.setTheme(t);
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = mount;
      if (!w || !h) return;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(mount);
    resize();
    const callouts = createPins(mount);

    let sim = createSim();
    simRef.current = sim;
    let lastBusy = '';
    let lastWaiting = 0;
    let last = performance.now();
    let raf = 0;
    // requestAnimationFrame already pauses in hidden tabs; the dt clamp
    // stops a jump when the tab comes back.
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (live.current.running) {
        step(sim, dt, live.current.counts, Math.random, live.current.hold);
        // station clips follow their block, then glide back (stationAnim)
        sim.segments.forEach((seg, k) => stations[k]?.update(seg.busy, seg.t, dt));
        mixer?.update(dt);
      }
      else if (sim.nextId > 1) {
        sim = createSim();
        simRef.current = sim;
      }

      const seen = new Set<number>();
      for (const b of sim.blocks) {
        seen.add(b.id);
        let m = meshes.get(b.id);
        if (!m) {
          m = new THREE.Mesh(blockGeo, blockMat(b));
          meshes.set(b.id, m);
          scene.add(m);
        }
        m.material = blockMat(b);
        if (b.quat) {
          // riding a recorded station segment: exact Blender rotation
          m.quaternion.set(...b.quat);
        } else {
          // face the direction of travel; parked blocks keep their last heading
          const dx = b.pos[0] - m.position.x;
          const dz = b.pos[2] - m.position.z;
          if (dx * dx + dz * dz > 1e-6) m.rotation.set(0, Math.atan2(-dz, dx), 0);
        }
        m.position.set(b.pos[0], b.pos[1], b.pos[2]);
      }
      for (const [id, m] of meshes) {
        if (!seen.has(id)) {
          scene.remove(m);
          meshes.delete(id);
        }
      }
      // roll the tyres by the distance covered (sign: forward along the heading)
      const fx = sim.forklift.pos[0] - forklift.group.position.x;
      const fz = sim.forklift.pos[1] - forklift.group.position.z;
      const along = fx * Math.cos(sim.forklift.heading) - fz * Math.sin(sim.forklift.heading);
      forklift.wheels.forEach((w, i) => { w.rotation.z -= along / (i < 2 ? WHEEL_R.front : WHEEL_R.rear); });
      forklift.group.position.set(sim.forklift.pos[0], 0, sim.forklift.pos[1]);
      forklift.group.rotation.y = sim.forklift.heading;
      forklift.carriage.position.y = sim.forklift.forkY;
      const f = sim.forklift;
      forkPallet.visible = f.load.length > 0;
      forkPallet.position.set(f.pos[0] + FORK_AHEAD * Math.cos(f.heading), f.forkY - FORK_FLOOR_Y, f.pos[1] - FORK_AHEAD * Math.sin(f.heading));
      forkPallet.rotation.y = f.heading;
      reworkPallet.visible = sim.blocks.some((b) => b.phase === 'onReworkPallet');
      // manual-send button: blocks waiting on the yellow pallet, forklift home
      const waiting = f.state === 'idle' && !sim.dispatch ? repairWaiting(sim) : 0;
      if (waiting !== lastWaiting) {
        lastWaiting = waiting;
        setRepairWaiting(waiting);
      }
      truck.position.x = TRUCK_DOCK[0] + sim.truck.offset;

      const c = live.current.counts;
      const busy = sim.segments.map((seg) => seg.busy !== null);
      const stopAt = live.current.lineStop?.station ?? null;
      const shiftStops = live.current.stopCounts ?? {};
      boards.draw(
        (card) => cardRows(card, c, live.current.running, busy, stopAt, stopsAt(live.current.lineStops, card.id).at(-1) ?? null, shiftStops[card.id] ?? 0),
        boardTheme,
        (card) => stopLevel(shiftStops[card.id] ?? 0),
      );
      // 0..1, about once a second
      const blink = 0.5 + 0.5 * Math.sin(now / 160);
      for (const { id, face } of boards.faces) {
        (face.material as THREE.MeshBasicMaterial).color.setScalar(stopLevel(shiftStops[id] ?? 0) === 'ok' ? 1 : 0.45 + 0.55 * blink);
      }
      for (const mc of machines) {
        const level = stopLevel(shiftStops[mc.id] ?? 0);
        if (tinted.get(mc.id) !== level) {
          tinted.set(mc.id, level);
          for (const t of mc.mats) {
            t.m.color.copy(t.color);
            t.m.emissive.copy(t.emissive);
            if (level !== 'ok') t.m.color.lerp(new THREE.Color(HALO[level]), 0.7);
          }
        }
        if (level === 'ok') continue;
        for (const t of mc.mats) t.m.emissive.setHex(HALO[level]).multiplyScalar(0.1 + 0.5 * blink);
      }
      const busyKey = busy.join();
      if (busyKey !== lastBusy) {
        lastBusy = busyKey;
        busyChanged.current?.(busy);
      }

      if (fly) {
        const k = 1 - Math.exp(-dt * 4);
        controls.target.lerp(fly.target, k);
        camera.position.lerp(fly.pos, k);
        // snap the last bit, so a straight-down view keeps its exact heading
        if (camera.position.distanceTo(fly.pos) < 0.05) {
          camera.position.copy(fly.pos);
          controls.target.copy(fly.target);
          fly = null;
        }
      }
      controls.update();
      controls.target.x = THREE.MathUtils.clamp(controls.target.x, roomMin.x, roomMax.x);
      controls.target.z = THREE.MathUtils.clamp(controls.target.z, roomMin.z, roomMax.z);
      // No roof: inside the walls' footprint the camera may go as high as it
      // likes; outside it, it stays above the wall tops so it never looks
      // through a wall from the side.
      const p = camera.position;
      const inside = p.x > roomMin.x && p.x < roomMax.x && p.z > roomMin.z && p.z < roomMax.z;
      p.y = Math.max(p.y, inside ? roomMin.y : ROOM.h + 1);
      post.render(renderer, scene, camera);
      gizmo.current?.(camera.quaternion);
      callouts.update(camera, sim, c, live.current.running, live.current.pins, ROOM.x0);
      nameTags.update(camera, live.current.labels, c, live.current.lineStop);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      disposed = true;
      mixer?.stopAllAction();
      draco.dispose();
      cancelAnimationFrame(raf);
      renderer.domElement.removeEventListener('pointerdown', onDown);
      renderer.domElement.removeEventListener('pointerup', onUp);
      renderer.domElement.removeEventListener('pointermove', onMove);
      ro.disconnect();
      controls.dispose();
      for (const m of meshes.values()) scene.remove(m);
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh) obj.geometry.dispose();
        if (obj instanceof THREE.Sprite) obj.material.map?.dispose();
        const mat = (obj as THREE.Mesh).material;
        if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((m) => m.dispose());
      });
      blockBoxGeo.dispose();
      blockStlGeo?.dispose();
      surfaces.dispose();
      env.dispose();
      post.dispose();
      Object.values(blockMats).forEach((m) => m.dispose());
      renderer.dispose();
      callouts.dispose();
      nameTags.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, []);

  useEffect(() => {
    applyTheme.current(theme);
  }, [theme]);

  useEffect(() => {
    if (focus) flyTo.current(focus.id);
  }, [focus]);

  if (noWebGL) {
    return (
      <div style={{ display: 'flex', height: '100%', alignItems: 'center', justifyContent: 'center', color: 'var(--text-secondary)' }}>
        3D is not supported on this device
      </div>
    );
  }
  return (
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>
      <div ref={mountRef} style={{ width: '100%', height: '100%' }} />
      <ViewGizmo onPick={(axis) => flyView.current(axis)} bind={bindGizmo} />
      {/* A partial yellow pallet can go to Line Repair before it holds a full batch. */}
      {waitingRepair > 0 && waitingRepair < REPAIR_BATCH && (
        <button
          type="button"
          onClick={() => { if (simRef.current) dispatchRepair(simRef.current); }}
          style={{
            position: 'absolute', left: 'calc(var(--view-left, 16px) + 140px)', bottom: 'var(--view-bottom, 16px)', padding: '8px 14px', borderRadius: 8,
            border: '1px solid #a16207', background: '#eab308', color: '#1f2937',
            fontFamily: 'inherit', fontSize: 13, fontWeight: 600, cursor: 'pointer',
            boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
          }}
        >
          Send to Line Repair ({waitingRepair}/{REPAIR_BATCH})
        </button>
      )}
    </div>
  );
}
