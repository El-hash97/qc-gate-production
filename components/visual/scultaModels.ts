import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { withBase } from '@/utils/basePath';
import { LAMP_GLOW } from './postFx';

// Models made in Sculta (scripts/sculta/*.sculta). The groups exist at once, so
// the simulation can move them; the meshes drop in on load.

// The parts under `node` as one mesh per material: fewer draw calls.
export function mergeByMaterial(node: THREE.Object3D): THREE.Mesh[] {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  node.updateWorldMatrix(true, true);
  const inv = node.matrixWorld.clone().invert();
  node.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const geo = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    byMat.set(o.material, [...(byMat.get(o.material) ?? []), geo]);
  });
  return [...byMat].map(([mat, geos]) => {
    if (mat instanceof THREE.MeshStandardMaterial && mat.emissive.getHex()) mat.emissiveIntensity = LAMP_GLOW;
    return new THREE.Mesh(mergeGeometries(geos), mat);
  });
}

type Done = (root: THREE.Object3D) => void;

export const WHEEL_R = { front: 0.32, rear: 0.25 };

// Forks pointing +x, origin = centre of the wheelbase at ground level.
// `carriage` slides up the mast (its y = fork top height); `wheels` (front two
// first) spin about z as it drives.
export function makeForklift(done: Done) {
  const group = new THREE.Group();
  const carriage = new THREE.Group();
  carriage.position.set(0.7, 0.06, 0);
  const wheels = ([
    [0.4, 0.45, WHEEL_R.front], [0.4, -0.45, WHEEL_R.front],
    [-0.75, 0.42, WHEEL_R.rear], [-0.75, -0.42, WHEEL_R.rear],
  ] as const).map(([x, z, r]) => {
    const w = new THREE.Group();
    w.position.set(x, r, z);
    return w;
  });
  group.add(carriage, ...wheels);
  new GLTFLoader().load(withBase('/models/forklift.glb'), ({ scene }) => {
    const part = (name: string) => mergeByMaterial(scene.getObjectByName(name)!);
    group.add(...part('body'));
    carriage.add(...part('carriage'));
    const front = part('wheel_front');
    const rear = part('wheel_rear');
    wheels.forEach((w, i) => w.add(...(i < 2 ? front : rear).map((m) => m.clone())));
    done(group);
  });
  return { group, carriage, wheels };
}

// A model that moves as one piece or not at all, e.g. 'truck'.
export function loadProp(file: string, done: Done): THREE.Group {
  const group = new THREE.Group();
  new GLTFLoader().load(withBase(`/models/${file}.glb`), ({ scene }) => {
    group.add(...mergeByMaterial(scene));
    done(group);
  });
  return group;
}
