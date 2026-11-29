// 找一找：渲染管线。PBR + 阴影 + 环境反射 + 环境光遮蔽（GTAO）+ 泛光 + ACES 色调映射 + 暗角。
// 画质分两档：high（桌面）全开；low（手机）关掉 GTAO 和泛光，阴影贴图减半。
import * as THREE from '../maze-3d/vendor/three.module.js';
import { EffectComposer } from './vendor/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/postprocessing/RenderPass.js';
import { GTAOPass } from './vendor/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from './vendor/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from './vendor/postprocessing/ShaderPass.js';
import { OutputPass } from './vendor/postprocessing/OutputPass.js';
import { RoomEnvironment } from './vendor/environments/RoomEnvironment.js';

export function pickQuality(search) {
  const q = new URLSearchParams(search).get('q');
  if (q === 'high' || q === 'low') return q;
  const coarse = globalThis.matchMedia && matchMedia('(pointer: coarse)').matches;
  return coarse && Math.min(screen.width, screen.height) < 900 ? 'low' : 'high';
}

// FXAA：最后一步抗锯齿，压住布料轮廓和 AO 边缘的锯齿
const FxaaShader = {
  uniforms: { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2(1, 1) } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 resolution;
    varying vec2 vUv;
    void main() {
      vec2 px = 1.0 / resolution;
      vec3 L = vec3(0.299, 0.587, 0.114);
      vec3 cM = texture2D(tDiffuse, vUv).rgb;
      float lNW = dot(texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * px).rgb, L);
      float lNE = dot(texture2D(tDiffuse, vUv + vec2(1.0, -1.0) * px).rgb, L);
      float lSW = dot(texture2D(tDiffuse, vUv + vec2(-1.0, 1.0) * px).rgb, L);
      float lSE = dot(texture2D(tDiffuse, vUv + vec2(1.0, 1.0) * px).rgb, L);
      float lM = dot(cM, L);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
      float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
      float red = max((lNW + lNE + lSW + lSE) * 0.03125, 1.0 / 128.0);
      float rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + red);
      dir = clamp(dir * rcp, -8.0, 8.0) * px;
      vec3 a = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
      vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
      float lB = dot(b, L);
      gl_FragColor = vec4((lB < lMin || lB > lMax) ? a : b, 1.0);
    }`,
};

// 暗角和一点点暖色，在色调映射之前做
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, vignette: { value: 0.32 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      vec2 d = vUv - 0.5;
      float v = 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      c.rgb *= v * vec3(1.02, 1.0, 0.97);
      gl_FragColor = c;
    }`,
};

export function createView(container, scene, camera, quality) {
  const high = quality === 'high';
  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
  const dpr = Math.min(window.devicePixelRatio || 1, high ? 2 : 1.5);
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  container.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.45;
  pmrem.dispose();

  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: high ? 4 : 2 });
  const composer = new EffectComposer(renderer, target);
  composer.setPixelRatio(dpr);
  composer.addPass(new RenderPass(scene, camera));
  let gtao = null;
  let bloom = null;
  if (high) {
    gtao = new GTAOPass(scene, camera, 1, 1);
    gtao.output = GTAOPass.OUTPUT.Default;
    gtao.blendIntensity = 1.0;
    gtao.updateGtaoMaterial({ radius: 0.3, distanceExponent: 1.4, thickness: 0.8, scale: 1.2, samples: 24, distanceFallOff: 1 });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 9, rings: 3, samples: 24 });
    composer.addPass(gtao);
    bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.12, 0.4, 2.0);
    composer.addPass(bloom);
  }
  composer.addPass(new ShaderPass(GradeShader));
  composer.addPass(new OutputPass());
  const fxaa = new ShaderPass(FxaaShader);
  composer.addPass(fxaa);

  return {
    renderer,
    quality,
    // 阴影贴图大小按画质调整；每次换房间新建的太阳要调用一次
    // 换房间时调用：阴影贴图大小按画质，曝光按房间（卫生间白瓷砖多，曝光低一点）
    setupRoom(room) {
      renderer.toneMappingExposure = room.exposure ?? 1;
      if (room.lamp) room.lamp.shadow.mapSize.set(high ? 1024 : 512, high ? 1024 : 512);
      const sun = room.sun;
      if (!sun) return;
      const n = high ? 2048 : 1024;
      sun.shadow.mapSize.set(n, n);
    },
    // 镜子：在镜子前面放一个 CubeCamera 拍一圈，结果当镜面的环境贴图。房间是静止的，拍一次就够
    bakeMirrors(room) {
      for (const m of room.mirrors) {
        const rt = new THREE.WebGLCubeRenderTarget(high ? 512 : 256, { type: THREE.HalfFloatType });
        const cam = new THREE.CubeCamera(0.05, 20, rt);
        m.updateMatrixWorld(true);
        m.getWorldPosition(cam.position);
        cam.position.add(new THREE.Vector3(0, 0, 1).transformDirection(m.matrixWorld).multiplyScalar(0.3));
        m.visible = false;
        cam.update(renderer, scene);
        m.visible = true;
        if (m.material.envMap) m.material.envMap.dispose();
        m.material.envMap = rt.texture;
        m.material.envMapIntensity = 1;
        m.material.needsUpdate = true;
      }
    },
    setSize(w, h) {
      renderer.setSize(w, h, false);
      composer.setSize(w, h);
      fxaa.uniforms.resolution.value.set(w * dpr, h * dpr);
    },
    render() {
      composer.render();
    },
  };
}
