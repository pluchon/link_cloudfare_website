import dustFragment from './shaders/dust.frag.glsl';
import dustVertexRaw from './shaders/dust.vert.glsl';
import holeFragment from './shaders/hole.frag.glsl';
import holeVertex from './shaders/hole.vert.glsl';
import { warpGlsl } from './warp';

const dustVertex = `${warpGlsl}\n${dustVertexRaw}`;

export { dustFragment, dustVertex, holeFragment, holeVertex };
