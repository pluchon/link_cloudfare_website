import { type MeshStandardMaterial, ShaderChunk, type Texture, type Vector3 } from 'three';
import type { MapKey } from './lightmap-cache';
import sample from './shaders/lightmap.glsl?raw';

const include = '#include <lights_fragment_maps>';
const original = 'vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );';
const declarations = [
  'uniform vec3 uDayWeights;',
  'uniform sampler2D uLightmapA;',
  'uniform sampler2D uSunsetLm;',
  'uniform sampler2D uNightLm;',
  'uniform sampler2D uCurtainClosedLm;',
  'uniform float uLightmapMix;',
  'uniform float uCurtainDim;',
].join('\n');

// Keep the native single lightmap if Three changes the chunk on upgrade.
export function applyLightmap(source: string) {
  const chunk = ShaderChunk.lights_fragment_maps;
  if (!chunk.includes(original) || !source.includes(include)) return source;
  return `${declarations}\n${source.replace(include, chunk.replace(original, sample))}`;
}

// Share the same bindings across materials so a new phase never recompiles the room.
export function createRoomLightmaps(
  uDayWeights: { value: Vector3 },
  loaded: Partial<Record<MapKey, Texture>>,
) {
  const sampler = () => ({ value: null as Texture | null });
  const uniforms = {
    uDayWeights,
    uLightmapA: sampler(),
    uNightLm: sampler(),
    uSunsetLm: sampler(),
    uCurtainClosedLm: sampler(),
    uLightmapMix: { value: 0 },
    uCurtainDim: { value: 1 },
  };

  function bind(fallback: Texture | null = uniforms.uLightmapA.value) {
    uniforms.uLightmapA.value = loaded.noon ?? fallback;
    uniforms.uSunsetLm.value = loaded.sunset ?? uniforms.uLightmapA.value;
    uniforms.uNightLm.value = loaded.night ?? fallback;
    uniforms.uCurtainClosedLm.value = loaded.noon_closed ?? fallback;
  }

  function attach(material: MeshStandardMaterial, fallback: Texture) {
    material.lightMap = fallback;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.fragmentShader = applyLightmap(shader.fragmentShader);
    };
    material.customProgramCacheKey = () => 'study-phase-lightmap-v5';
  }

  // A late texture should fade in even if the fabric has already stopped.
  function updateCurtain(closed: number, dt: number, reduced: boolean) {
    const mix = uniforms.uLightmapMix;
    const target = loaded.noon_closed ? closed : 0;
    const delta = target - mix.value;
    mix.value =
      reduced || Math.abs(delta) < 0.001 ? target : mix.value + delta * Math.min(dt * 24, 1);
    uniforms.uCurtainDim.value = 1 - (1 - uDayWeights.value.z) * (closed * 0.42 - mix.value * 0.3);
    return mix.value !== target;
  }

  return { bind, attach, updateCurtain };
}
