import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Theme } from '@/hooks/useTheme';

// Lamps are this much brighter than white, so only they (and hard glints on
// metal) pass the bloom threshold: white walls, floor and boards stay crisp.
export const LAMP_GLOW = 4;

// The colour grade: cool shadows, warm highlights, a little more contrast and
// colour. Mild on purpose: red, orange and green carry the line status.
const GRADE: Record<Theme, { exposure: number; contrast: number; saturation: number; shadow: number[]; light: number[] }> = {
  dark: { exposure: 1.4, contrast: 0.35, saturation: 1.12, shadow: [-0.008, 0.002, 0.02], light: [1.04, 1, 0.94] },
  light: { exposure: 1.06, contrast: 0.3, saturation: 1.12, shadow: [-0.01, 0, 0.022], light: [1.01, 1, 0.985] },
};

const quad = (uniforms: Record<string, THREE.IUniform>, body: string) => new FullScreenQuad(new THREE.ShaderMaterial({
  uniforms,
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
  fragmentShader: `varying vec2 vUv; ${body}`,
  depthTest: false,
  depthWrite: false,
}));

// Draws the scene in HDR, then bloom at a quarter of the size, then one pass to
// the canvas that adds the two and grades the colours. Not three's own setEffects(): that antialiases twice and adds full
// screen passes.
export function createPostFx() {
  // Bloom needs float colour buffers; PCs without them keep the plain picture.
  const gl = document.createElement('canvas').getContext('webgl2');
  const hdr = !!gl?.getExtension('EXT_color_buffer_float');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  if (!hdr) {
    return { antialias: true, render: (r: THREE.WebGLRenderer, s: THREE.Scene, c: THREE.Camera) => r.render(s, c), setTheme(_: Theme) {}, dispose() {} };
  }

  // resolving the unused depth buffer alone costs 10 ms a frame at 1080p on an Intel UHD
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false, resolveStencilBuffer: false });
  const small = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.24, 0.4, 1);
  // 4 x 4 pixels averaged into one, so thin lamps do not flicker as the camera moves
  const shrink = quad({ tScene: { value: target.texture }, px: { value: new THREE.Vector2() } }, `
    uniform sampler2D tScene; uniform vec2 px;
    void main() {
      gl_FragColor = .25 * (texture2D(tScene, vUv + px) + texture2D(tScene, vUv - px)
        + texture2D(tScene, vUv + px * vec2(1., -1.)) + texture2D(tScene, vUv - px * vec2(1., -1.)));
    }`);
  const grade = {
    exposure: { value: 1 }, contrast: { value: 0 }, saturation: { value: 1 },
    shadow: { value: [0, 0, 0] }, light: { value: [1, 1, 1] },
  };
  const final = quad({ tScene: { value: target.texture }, tBloom: { value: bloom.renderTargetsHorizontal[0].texture }, ...grade }, `
    uniform sampler2D tScene; uniform sampler2D tBloom;
    uniform float exposure; uniform float contrast; uniform float saturation;
    uniform vec3 shadow; uniform vec3 light;
    void main() {
      vec3 c = exposure * (texture2D(tScene, vUv).rgb + texture2D(tBloom, vUv).rgb);
      // above .9 the brightest channel eases to 1 and the others follow, so lamps keep their colour
      float peak = max(c.r, max(c.g, c.b));
      if (peak > .9) c *= (1. - .01 / (peak - .8)) / peak;
      c = sRGBTransferOETF(vec4(c, 1.)).rgb;
      c = mix(c, c * c * (3. - 2. * c), contrast);
      float l = dot(c, vec3(.2126, .7152, .0722));
      c = mix(vec3(l), c, saturation);
      gl_FragColor = vec4(c * mix(vec3(1.), light, l) + shadow * (1. - l) * (1. - l), 1.);
    }`);
  const size = new THREE.Vector2();

  return {
    antialias: false, // the HDR buffer is antialiased instead of the canvas
    render(r: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
      const { x: w, y: h } = r.getDrawingBufferSize(size);
      if (target.width !== w || target.height !== h) {
        target.setSize(w, h);
        small.setSize(Math.ceil(w / 4), Math.ceil(h / 4));
        bloom.setSize(w / 4, h / 4);
        (shrink.material as THREE.ShaderMaterial).uniforms.px.value.set(1 / w, 1 / h);
      }
      r.setRenderTarget(target);
      r.render(scene, camera);
      r.setRenderTarget(small);
      shrink.render(r);
      bloom.render(r, small, small, 0, false);
      r.setRenderTarget(null);
      final.render(r);
    },
    setTheme(t: Theme) {
      for (const k of Object.keys(grade) as (keyof typeof grade)[]) grade[k].value = GRADE[t][k];
    },
    dispose() {
      for (const o of [target, small, bloom, shrink, shrink.material, final, final.material]) o.dispose();
    },
  };
}
