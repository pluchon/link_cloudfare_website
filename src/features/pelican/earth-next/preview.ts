import * as T from 'three';
import { createPelicanGltfLoader, pelicanAssetUrl } from '../assets';
import { cycle, details } from './cycle';
import { flight, parseViews } from './flight';
import { flotilla } from './flotilla';
import { halos } from './halos';
import { skyDome, surface } from './materials';
import { residents } from './residents';
import { daylight } from './sun';
import { wildlife } from './wildlife';

const textures = {
  meadow: 'meadow',
  trail: 'dirt_trail',
  granite: 'cliff_granite',
  sandstone: 'navajo_sandstone',
  Shelf: 'shelf',
  Harbor: 'harbor',
  Grass: 'grass',
  Pine: 'pine',
  Shrub: 'shrub',
};
function disposeTree(root: T.Object3D) {
  root.traverse((o) => {
    if (o instanceof T.Mesh || o instanceof T.Points) {
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
      if (o instanceof T.InstancedMesh) o.dispose();
    }
  });
}
export function mountSurvey(root: HTMLElement) {
  const canvas = root.querySelector('canvas');
  const hud = root.querySelector('output');
  if (!canvas || !hud) return;
  const controller = new AbortController();
  const { signal } = controller;
  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(50, 1, 0.16, 23000);
  const renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.01;
  const sun = daylight(scene, renderer);
  const light = cycle(root, signal);
  const moving = details();
  const locals = residents();
  const seconds = { value: 0 };
  scene.add(skyDome(light.zones, seconds));
  const maps = new Map<string, T.Texture>();
  const bundle = createPelicanGltfLoader();
  const size = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5, Math.sqrt(2250000 / (w * h))));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
  };
  size();
  const start = async () => {
    const response = await fetch(pelicanAssetUrl('next_views.json'), { signal });
    if (!response.ok) throw new Error('找不到本地机位');
    const views = parseViews(await response.json());
    if (signal.aborted) return;
    const loader = new T.TextureLoader();
    await Promise.all(
      Object.entries(textures).map(async ([key, name]) => {
        const t = await loader.loadAsync(pelicanAssetUrl(`next_${name}_01.webp`));
        if (signal.aborted) {
          t.dispose();
          return;
        }
        if (key !== 'Shelf') t.colorSpace = T.SRGBColorSpace;
        if (key === key.toLowerCase()) t.wrapS = t.wrapT = T.RepeatWrapping;
        else t.flipY = false;
        if (key === 'Harbor') t.wrapS = T.RepeatWrapping;
        t.anisotropy = 4;
        maps.set(key, t);
      }),
    );
    if (signal.aborted) return;
    let ecology: ReturnType<typeof wildlife> | undefined;
    let sail: ReturnType<typeof flotilla> | undefined;
    const done = new Set<T.Material>();
    for (const name of ['terrain', 'landmarks', 'canyon', 'season', 'sea']) {
      const gltf = await bundle.loader.loadAsync(pelicanAssetUrl(`next_${name}.glb`));
      if (signal.aborted) {
        disposeTree(gltf.scene);
        return;
      }
      scene.add(gltf.scene);
      if (name === 'sea') sail = flotilla(gltf.scene, scene);
      gltf.scene.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        const m = o.material;
        if (!(m instanceof T.MeshStandardMaterial)) throw new Error('材质类型异常');
        if (!done.has(m)) {
          surface(m, maps, seconds, light.zones, locals.shade);
          done.add(m);
        }
        if (m.name.startsWith('Wild')) return;
        if (m.name.startsWith('Native')) {
          locals.add(o, m.name);
          o.receiveShadow = true;
          return;
        }
        moving.add(o);
        if (!/^Sea_(Ferry|Tug|Cargo|Dory|Seine|Skylark|Prop)_/.test(o.name)) sun.add(o, m.name);
        o.receiveShadow = true;
      });
      if (name === 'sea') ecology = wildlife(gltf.scene, scene);
    }
    halos(scene, light.zones);
    size();
    const controls = flight(root, canvas, camera, views, signal);
    window.addEventListener(
      'resize',
      () => {
        size();
        controls.resize();
      },
      { signal },
    );
    // Upload the texture atlases and link the shared programs before flight.
    for (const texture of maps.values()) renderer.initTexture(texture);
    await renderer.compileAsync(scene, camera);
    if (signal.aborted) return;
    renderer.shadowMap.needsUpdate = true;
    let peak = 0,
      peakCalls = 0;
    let last = performance.now(),
      stamp = last,
      frames = 0;
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.06, (now - last) * 0.001);
      last = now;
      controls.step(dt);
      seconds.value += dt;
      if (
        Math.abs(canvas.clientHeight * renderer.getPixelRatio() - canvas.height) > 1 ||
        Math.abs(canvas.clientWidth * renderer.getPixelRatio() - canvas.width) > 1
      ) {
        size();
        controls.resize();
      }
      sail?.(seconds.value, camera, controls.follow());
      ecology?.(seconds.value, camera, controls.follow());
      light.step(camera.position, dt);
      locals.step(camera.position);
      moving.step(camera.position, seconds.value);
      sun.follow(camera, light.zones.value);
      renderer.render(scene, camera);
      peak = Math.max(peak, renderer.info.render.triangles);
      peakCalls = Math.max(peakCalls, renderer.info.render.calls);
      frames++;
      if (now - stamp >= 750) {
        const { calls, triangles } = renderer.info.render;
        hud.value = `${Math.round((frames * 1000) / (now - stamp))} FPS · ${calls} calls · ${triangles.toLocaleString('en-US')} △`;
        hud.title = `采样峰值 ${peakCalls} calls · ${peak} △`;
        // Keep the cold shadow pass in the peak until the page is reloaded.
        stamp = now;
        frames = 0;
      }
    });
  };
  start().catch((error) => {
    if (!signal.aborted) {
      hud.value = '加载失败，请检查本地导出物';
      console.error(error);
    }
  });
  return () => {
    controller.abort();
    renderer.setAnimationLoop(null);
    sun.dispose();
    disposeTree(scene);
    for (const t of maps.values()) t.dispose();
    bundle.dispose();
    renderer.dispose();
  };
}
