import { Data3DTexture, LinearFilter, RedFormat, RepeatWrapping } from 'three';

// One filtered lookup replaces eight corner hashes and their interpolation per octave.
export function nebulaNoise() {
  const side = 64;
  const samples = new Uint8Array(side ** 3);
  let state = 17185;
  for (let i = 0; i < samples.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    samples[i] = state >>> 24;
  }
  const texture = new Data3DTexture(samples, side, side, side);
  texture.format = RedFormat;
  texture.minFilter = texture.magFilter = LinearFilter;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}
