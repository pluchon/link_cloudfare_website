import * as T from 'three';
import atmosphere from './atmosphere.glsl?raw';
import effects from './effects.glsl?raw';
import ground from './ground.glsl?raw';
import pose from './pose.glsl?raw';
import sky from './sky.glsl?raw';
import stroke from './stroke.glsl?raw';
import water from './water.glsl?raw';

export function skyDome(zones: T.IUniform<T.Vector4>, seconds: T.IUniform<number>) {
  return new T.Mesh(
    new T.SphereGeometry(13000, 32, 16),
    new T.ShaderMaterial({
      uniforms: { zones, seconds },
      side: T.BackSide,
      depthWrite: false,
      vertexShader:
        'uniform float seconds; varying vec3 vSurvey; void main(){ vSurvey=position+cameraPosition; gl_Position=projectionMatrix*viewMatrix*vec4(vSurvey,1.); }',
      fragmentShader: atmosphere + sky,
    }),
  );
}

export function surface(
  m: T.MeshStandardMaterial,
  maps: Map<string, T.Texture>,
  seconds: T.IUniform<number>,
  zones: T.IUniform<T.Vector4>,
  shade: { points: T.IUniform<T.Vector4[]>; count: T.IUniform<number> },
) {
  const kind = m.name;
  const plant = maps.get(kind);
  const land = ['Land', 'Rust', 'Granite', 'Trail', 'SeaRock'].includes(kind);
  const wet = ['River', 'Ocean', 'Lake'].includes(kind);
  if (plant) {
    m.map = plant;
    m.alphaTest = 0.44;
    m.side = T.DoubleSide;
  }
  if (['Leaves', 'Craft', 'BloomField', 'Harbor', 'Ice', 'Snow', 'Rust', 'Granite'].includes(kind))
    m.side = T.DoubleSide;
  if (kind === 'Shaft' || kind === 'Reflection') {
    m.side = T.DoubleSide;
    m.transparent = true;
    m.blending = T.AdditiveBlending;
    m.depthWrite = false;
  }
  if (kind === 'Vapor' || kind === 'River') {
    m.transparent = true;
    m.forceSinglePass = true;
    m.depthWrite = false;
    if (kind === 'Vapor') m.side = T.DoubleSide;
  }
  if (kind === 'Steam') {
    m.transparent = true;
    m.forceSinglePass = true;
    m.depthWrite = false;
    m.side = T.DoubleSide;
  }
  if (kind === 'Bunting') m.side = T.DoubleSide;
  if (kind === 'Spa') m.roughness = 0.23;
  if (kind === 'Harbor') m.alphaTest = 0;
  if (kind === 'Ice') {
    m.emissive.setRGB(0.009, 0.03, 0.052);
    m.roughness = 0.26;
  }
  if (wet) {
    m.roughness = 0.27;
  }
  if (kind === 'Grass' || kind === 'Shrub') {
    m.color.setRGB(1.26, 1.38, 1.07);
    m.emissiveMap = plant ?? null;
    m.emissive.setRGB(0.48, 0.52, 0.29);
  }
  m.customProgramCacheKey = () => kind;
  m.onBeforeCompile = (shader) => {
    const native = kind.startsWith('Native');
    const wild = kind.startsWith('Wild');
    const flight = kind === 'WildGull' || kind === 'WildEagle';
    shader.vertexShader =
      (wild
        ? 'attribute vec2 stroke;\n#define ' +
          (flight ? 'WILD_FLIGHT' : 'WILD_SWIM') +
          '\n' +
          (kind === 'WildTrout'
            ? '#define WILD_TROUT\n'
            : kind === 'WildHumpback'
              ? '#define WILD_WHALE\n'
              : '')
        : '') +
      'uniform float seconds; varying vec3 vSurvey; varying vec3 vWorldNormal;\n' +
      (native ? `#define ${kind.toUpperCase()}\n${pose}\n` : '') +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
 ${kind === 'Vapor' ? 'transformed.x+=.22*sin(seconds*1.3+position.y*1.6);' : ''}
 ${kind === 'Steam' ? 'transformed.x+=color.g*(.83+.53*sin(seconds+color.b*21.));' : ''}
 ${kind === 'Bunting' ? 'transformed.x+=.18*sin(seconds*2.1+position.y*.86)*max(0.,165.73-position.y);' : ''}
 ${wild ? stroke : ''}
 ${native ? 'transformed=pose(transformed,floor(uv.x*8.+.5),instanceMatrix[3].xyz);' : ''}
 vec4 survey=vec4(transformed,1.);
 #ifdef USE_INSTANCING
  survey=instanceMatrix*survey;
 #endif
 vSurvey=(modelMatrix*survey).xyz;
 vWorldNormal=normalize(transformedNormal*mat3(viewMatrix));
 #include <project_vertex>`,
      );
    Object.assign(shader.uniforms, { seconds, zones });
    if (kind === 'Ocean') shader.uniforms.shelfDepth = { value: maps.get('Shelf') };
    if (kind === 'Land')
      Object.assign(shader.uniforms, { hoofCount: shade.count, hoofShade: shade.points });
    if (land)
      for (const key of ['meadow', 'trail', 'granite', 'sandstone'])
        shader.uniforms[key] = { value: maps.get(key) };
    shader.fragmentShader =
      `${native ? 'varying float tintSeed;' : ''}varying vec3 vWorldNormal;\n#define ${kind.toUpperCase()}\n${atmosphere}\n${land ? ground : wet ? water : ''}\n` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
 ${land ? 'diffuseColor.rgb=pigment(diffuseColor.rgb);' : wet ? 'diffuseColor.rgb=current(diffuseColor.rgb);' : ''}`,
        )
        .replace(
          '#include <opaque_fragment>',
          `${effects}
 #include <opaque_fragment>`,
        );
  };
  m.needsUpdate = true;
}
