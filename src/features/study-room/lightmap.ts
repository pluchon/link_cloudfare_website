import { ShaderChunk } from 'three';
import sample from './shaders/lightmap.glsl?raw';

const include = '#include <lights_fragment_maps>';
const original = 'vec4 lightMapTexel = texture2D( lightMap, vLightMapUv );';
const declarations = [
  'uniform sampler2D uLightmapA;',
  'uniform sampler2D uLightmapB;',
  'uniform sampler2D uCurtainClosedLm;',
  'uniform float uLightmapMix;',
  'uniform float uCurtainCloseMix;',
  'uniform float uCurtainDim;',
].join('\n');

// Keep the native single lightmap if Three changes the chunk on upgrade.
export function applyLightmap(source: string) {
  const chunk = ShaderChunk.lights_fragment_maps;
  if (!chunk.includes(original) || !source.includes(include)) return source;
  return declarations + '\n' + source.replace(include, chunk.replace(original, sample));
}
