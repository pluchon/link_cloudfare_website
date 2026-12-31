import * as T from 'three';
import { createPelicanGltfLoader, pelicanAssetUrl } from '../assets';
import { weatherField } from './clouds';
import { cycle, details } from './cycle';
import { flight, parseViews } from './flight';
import { flotilla } from './flotilla';
import { halos } from './halos';
import { harborLight } from './harbor-light';
import { skyDome, surface } from './materials';
import { qualityController } from './quality';
import { residents } from './residents';
import { shoreDistance } from './shore';
import { daylight } from './sun';
import { swathMaterial } from './swath';
import { wildlife } from './wildlife';

const textures = {
  pigments: 'pigments',
  Shelf: 'shelf',
  Beds: 'beds',
  Harbor: 'promenade',
  Grass: 'tufts',
  Pine: 'spruce',
  Shrub: 'thicket',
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
  const quality = qualityController();
  document.addEventListener('visibilitychange', quality.pause, { signal });
  let seabed: T.Mesh | undefined;
  const floor: T.Mesh[] = [];
  const slopes: T.Mesh[] = [];
  const sandbars: T.Mesh[] = [];
  const probe = new T.Raycaster();
  probe.ray.direction.set(0, -1, 0);
  const hits: T.Intersection[] = [];
  const previous = new T.Vector3(Infinity, Infinity, Infinity);
  const locals = residents();
  const seconds = { value: 0 };
  const illumination = {
    seconds,
    zones: light.zones,
    sunDirection: sun.direction,
    weather: new T.Uniform(weatherField()),
  };
  // Let early depth testing reject hidden sky and sea before shading waves
  // and clouds. Both still precede transparent foam, ice shafts and spray.
  const sky = skyDome(illumination);
  sky.renderOrder = 2;
  scene.add(sky);
  const maps = new Map<string, T.Texture>();
  const bundle = createPelicanGltfLoader();
  const size = () => {
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    renderer.setPixelRatio(
      quality.current.scale * Math.min(devicePixelRatio, 1.5, Math.sqrt(2250000 / (w * h))),
    );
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
        if (key === 'pigments') {
          t.wrapS = t.wrapT = T.RepeatWrapping;
        } else {
          t.flipY = false;
          if (key !== 'Shelf' && key !== 'Beds') t.colorSpace = T.SRGBColorSpace;
        }
        if (key === 'Harbor') t.wrapS = T.RepeatWrapping;
        t.anisotropy = 4;
        maps.set(key, t);
      }),
    );
    if (signal.aborted) return;
    let ecology: ReturnType<typeof wildlife> | undefined;
    let sail: ReturnType<typeof flotilla> | undefined;
    const done = new Set<T.Material>();
    const blooms: T.InstancedMesh[] = [];
    const patches: T.InstancedMesh[] = [];
    const crowns: T.InstancedMesh[] = [];
    for (const name of ['terrain', 'landmarks', 'canyon', 'season', 'sea']) {
      const gltf = await bundle.loader.loadAsync(pelicanAssetUrl(`next_${name}.glb`));
      if (signal.aborted) {
        disposeTree(gltf.scene);
        return;
      }
      scene.add(gltf.scene);
      if (name === 'sea') sail = flotilla(gltf.scene, scene);
      // Record high meshes before pairing, independent of GLB node order.
      gltf.scene.traverse((o) => {
        if (o instanceof T.InstancedMesh && o.name.startsWith('Detail')) {
          moving.add(o);
          crowns.push(o);
        }
      });
      gltf.scene.traverse((o) => {
        if (!(o instanceof T.Mesh)) return;
        let m = o.material;
        if (!(m instanceof T.MeshStandardMaterial)) throw new Error('材质类型异常');
        // The estuary spit shares Craft with buildings in the GLB. Give just
        // its surface the sandy shore shader without altering collision tiles.
        if (o.name.startsWith('Sand_spit')) {
          m = m.clone();
          m.name = 'Spit';
          o.material = m;
          sandbars.push(o);
        }
        if (!done.has(m)) {
          surface(m, maps, illumination, locals.shade);
          done.add(m);
        }
        // Draw the river's depth first. Transparent spray must still pass that depth test.
        if (m.name === 'Spume') o.renderOrder = 1;
        if (m.name === 'Ocean') o.renderOrder = 1;
        if (m.name === 'Harbor' || m.name === 'Viaduct' || o.name.startsWith('Wind_window'))
          o.renderOrder = -1;
        if (m.name === 'Spray') o.renderOrder = 2;
        if (m.name.startsWith('Wild')) return;
        if (m.name.startsWith('Native')) {
          locals.add(o, m.name);
          o.receiveShadow = true;
          return;
        }
        if (
          ['Land', 'Bedrock', 'SeaRock', 'FarRange'].includes(m.name) ||
          o.name.startsWith('Wavecut')
        )
          floor.push(o);
        // The opaque ocean hides the outer shelf from all above-water cameras.
        if (m.name === 'Bedrock') {
          seabed = o;
          return;
        }
        if (m.name === 'Land') slopes.push(o);
        if (o instanceof T.InstancedMesh && m.name === 'Floret') {
          const layer = moving.flowers.add(
            o,
            swathMaterial(o.name, maps, illumination, moving.flowers.reach),
          );
          blooms.push(o);
          if (layer) {
            patches.push(layer);
            scene.add(layer);
          }
          o.receiveShadow = true;
          return;
        }
        if ((m.name === 'Crown' || m.name === 'Frond') && o.name.startsWith('Detail')) {
          o.receiveShadow = true;
          return;
        }
        const group = moving.add(o);
        if (!/^Sea_(Ferry|Tug|Cargo|Dory|Seine|Skylark|Prop)_/.test(o.name))
          sun.add(o, m.name, group);
        o.receiveShadow = true;
      });
      if (name === 'sea') ecology = wildlife(gltf.scene, scene);
    }
    maps.set('Shore', shoreDistance(slopes.concat(sandbars)));
    maps.set('Spill', harborLight(scene));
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
    function active(group: T.InstancedMesh[]) {
      let sum = 0;
      for (let i = 0; i < group.length; i++) sum += group[i].count;
      return sum;
    }
    let longest = 0;
    let peak = 0,
      peakCalls = 0;
    let last = performance.now(),
      stamp = last,
      frames = 0;
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.06, (now - last) * 0.001);
      longest = Math.max(longest, now - last);
      last = now;
      if (!document.hidden && quality.sample(now)) size();
      controls.step(dt);
      const eye = camera.position;
      // Low passes through the western fields follow rising ground. Leave the
      // caves, bridges and open water free for inspection from below.
      const west = eye.x > -750 && eye.x < -120 && eye.z > -255 && eye.z < 640 && eye.y < 170;
      const diving = eye.y < 0;
      if ((diving || west) && !previous.equals(eye)) {
        probe.ray.origin.set(eye.x, 450, eye.z);
        hits.length = 0;
        probe.intersectObjects(diving ? floor : slopes, false, hits);
        const hit = hits[0];
        if (hit) {
          const safe = hit.point.y + (diving || hit.point.y < 1 ? 0.68 : 1.18);
          if (safe > 0 && previous.y < 0 && previous.distanceToSquared(eye) < 144) {
            eye.copy(previous);
          } else eye.y = Math.max(eye.y, safe);
        }
      }
      previous.copy(eye);
      if (seabed) seabed.visible = eye.y < 0.3;
      const far = eye.y < 0 ? 780 : 23000;
      if (camera.far !== far) {
        camera.far = far;
        camera.updateProjectionMatrix();
      }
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
      moving.step(camera, seconds.value, quality.current);
      sun.follow(camera, light.zones.value, quality.current);
      renderer.render(scene, camera);
      peak = Math.max(peak, renderer.info.render.triangles);
      peakCalls = Math.max(peakCalls, renderer.info.render.calls);
      frames++;
      if (now - stamp >= 750) {
        const { calls, triangles } = renderer.info.render;
        hud.value = `${Math.round((frames * 1000) / (now - stamp))} FPS · ${calls} calls · ${triangles.toLocaleString('en-US')} △`;
        hud.title = `采样峰值 ${peakCalls} calls · ${peak} △ · 档位 ${quality.level + 1}/4 · ${canvas.width}×${canvas.height} · 阴影 ${quality.current.map} · 近花 ${active(blooms)} · 中花 ${active(patches)} · 精细植被 ${active(crowns)} · 窗口最长帧 ${longest.toFixed(1)} ms`;
        longest = 0;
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
    illumination.weather.value.dispose();
    sky.material.uniforms.billows.value.dispose();
    disposeTree(scene);
    for (const t of maps.values()) t.dispose();
    bundle.dispose();
    renderer.dispose();
  };
}
