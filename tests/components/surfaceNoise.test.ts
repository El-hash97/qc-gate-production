import { describe, it, expect } from 'vitest';
import { noiseVolume, surfaceKind } from '@/components/visual/surfaceNoise';

describe('noiseVolume', () => {
  const n = 16;
  const v = noiseVolume(n, 4);
  const h = (x: number, y: number, z: number) => v[((z * n + y) * n + x) * 4];

  it('tiles: the step across the wrap is no bigger than the steps inside', () => {
    let inside = 0;
    let wrap = 0;
    for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
      for (let i = 0; i < n - 1; i++) inside = Math.max(inside, Math.abs(h(i + 1, a, b) - h(i, a, b)));
      wrap = Math.max(wrap, Math.abs(h(0, a, b) - h(n - 1, a, b)), Math.abs(h(a, 0, b) - h(a, n - 1, b)), Math.abs(h(a, b, 0) - h(a, b, n - 1)));
    }
    expect(wrap).toBeLessThanOrEqual(inside * 1.2);
  });

  it('spreads around mid-grey and is the same on every load', () => {
    const r = Array.from({ length: n ** 3 }, (_, i) => v[i * 4]);
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    expect(mean).toBeGreaterThan(105);
    expect(mean).toBeLessThan(150);
    expect(Math.max(...r) - Math.min(...r)).toBeGreaterThan(90);
    expect(noiseVolume(n, 4)).toEqual(v);
  });
});

describe('surfaceKind', () => {
  const kind = (name: string, metalness = 0, transparent = false) => surfaceKind({ name, metalness, transparent });
  it('maps the Blender materials, and leaves guards and eyes alone', () => {
    expect(kind('Jalan pabrik')).toBe('concrete');
    expect(kind('block mentah')).toBe('cast');
    expect(kind('Steel_-_Satin.002')).toBe('steel');
    expect(kind('Metal.008', 1)).toBe('steel');
    expect(kind('AvatarBody')).toBe('cloth');
    expect(kind('Material.002', 0.36)).toBe('paint');
    expect(kind('fence_Warna hoist', 0, true)).toBeNull();
    expect(kind('AvatarLeftEyeball')).toBeNull();
  });
});
