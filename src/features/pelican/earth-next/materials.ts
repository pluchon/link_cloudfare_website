import * as T from 'three';
import atmosphere from './atmosphere.glsl?raw';
import { cloudRelief } from './clouds';
import effects from './effects.glsl?raw';
import ground from './ground.glsl?raw';
import pose from './pose.glsl?raw';
import sky from './sky.glsl?raw';
import stroke from './stroke.glsl?raw';
import water from './water.glsl?raw';

export type Illumination = {
  seconds: T.IUniform<number>;
  zones: T.IUniform<T.Vector4>;
  sunDirection: T.IUniform<T.Vector3>;
  weather: T.IUniform<T.Texture>;
};

// Keep the directional PCF disk stationary in shadow space, with a soft
// border before the local map runs out. Never mutate Three's global chunks.
const localShadows = T.ShaderChunk.shadowmap_pars_fragment
  .replace('interleavedGradientNoise( gl_FragCoord.xy ) * PI2', '0.63')
  .replace(
    'return mix( 1.0, shadow, shadowIntensity );',
    `
    vec2 border = abs(shadowCoord.xy * 2. - 1.);
    float fade = smoothstep(.79, .99, max(border.x, border.y));
    return mix(1., shadow, shadowIntensity * (1. - fade));
  `,
  );

export function skyDome(illumination: Illumination) {
  return new T.Mesh(
    new T.SphereGeometry(13000, 32, 16),
    new T.ShaderMaterial({
      uniforms: { ...illumination, billows: { value: cloudRelief() } },
      side: T.BackSide,
      depthWrite: false,
      vertexShader:
        'uniform float seconds; varying vec3 vSurvey; void main(){ vSurvey=position+cameraPosition; gl_Position=projectionMatrix*viewMatrix*vec4(vSurvey,1.); gl_Position.z=gl_Position.w; }',
      fragmentShader: atmosphere + sky,
    }),
  );
}

export function surface(
  m: T.MeshStandardMaterial,
  maps: Map<string, T.Texture>,
  illumination: Illumination,
  shade: { points: T.IUniform<T.Vector4[]>; count: T.IUniform<number> },
) {
  const kind = m.name;
  const plant = maps.get(kind);
  const land = ['Land', 'Rust', 'Granite', 'Trail', 'SeaRock', 'Bedrock', 'Spit'].includes(kind);
  const lagoon = kind === 'Lagoon';
  const wet = lagoon || ['River', 'Ocean', 'Lake'].includes(kind);
  // Painted, non-metal surfaces get their highlights from our directional
  // brushwork. Use Three's diffuse pass without the GGX lobe and DFG lookup.
  const matte =
    land ||
    plant ||
    lagoon ||
    [
      'Ocean',
      'Harbor',
      'Craft',
      'Crown',
      'Leaves',
      'Frond',
      'Floret',
      'Schist',
      'Masonry',
      'Ashlar',
      'Viaduct',
      'FarRange',
      'Alpine',
    ].includes(kind);
  if (plant) {
    m.map = plant;
    m.alphaTest = 0.44;
    m.side = T.DoubleSide;
  }
  if (
    ['Leaves', 'Craft', 'Crown', 'Floret', 'Harbor', 'Ice', 'Snow', 'Rust', 'Granite'].includes(
      kind,
    )
  )
    m.side = T.DoubleSide;
  if (kind === 'Shaft' || kind === 'Reflection') {
    m.side = T.DoubleSide;
    m.transparent = true;
    m.blending = T.AdditiveBlending;
    m.depthWrite = false;
  }
  if (kind === 'Rush' || kind === 'Spray') m.side = T.DoubleSide;
  if (kind === 'Footpath' || kind === 'Frond' || kind === 'Kelp') m.side = T.DoubleSide;
  if (lagoon) {
    m.transparent = true;
    m.side = T.DoubleSide;
    m.forceSinglePass = true;
  }
  if (kind === 'Spray' || kind === 'Spume') {
    m.transparent = true;
    m.depthWrite = false;
    m.forceSinglePass = true;
  }
  if (kind === 'Vapor' || kind === 'River') {
    m.transparent = true;
    m.forceSinglePass = true;
    // Near falls must occlude downstream bends when looking out over the lake lip.
    m.depthWrite = kind === 'River';
    if (kind === 'Vapor') m.side = T.DoubleSide;
  }
  if (kind === 'Steam') {
    m.transparent = true;
    m.forceSinglePass = true;
    m.depthWrite = false;
    m.side = T.DoubleSide;
  }
  if (kind === 'Bunting' || kind === 'Ocean') m.side = T.DoubleSide;
  if (kind === 'Spa') m.roughness = 0.23;
  if (kind === 'Harbor') m.alphaTest = 0;
  // Closed extrusions cast from the far wall. Preserve the front depth on
  // thin leaves and fronds, whose silhouette needs both sides.
  if (['Harbor', 'Rust', 'Granite', 'Craft'].includes(kind)) m.shadowSide = T.BackSide;
  if (kind === 'Ice') {
    // The closed vault casts from its far surface to keep the sunlit snow free of self-shadow stripes.
    m.shadowSide = T.BackSide;
    m.emissive.setRGB(0.009, 0.03, 0.052);
    m.roughness = 0.26;
  }
  if (wet && !matte) m.roughness = 0.27;
  if (kind === 'Grass' || kind === 'Shrub') {
    m.color.setRGB(1.06, 1.09, 1.02);
    m.emissiveMap = plant ?? null;
    m.emissive.setRGB(0.23, 0.25, 0.16);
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
 ${
   kind === 'Rush'
     ? 'transformed.x+=.038*pow(max(position.y,0.),2.)*sin(seconds*1.9+instanceMatrix[3].x*.4+instanceMatrix[3].z*.27);'
     : ''
 }
 ${
   kind === 'Frond'
     ? `
  float wind=dot(instanceMatrix[3].xz,vec2(.14,.23))+seconds*1.56;
  float bend=smoothstep(4.6,8.9,position.y);
  vec2 tip=position.xz-vec2(2.3,0.);
  transformed.xz+=bend*vec2(.18*sin(wind),.09*cos(1.7*wind));
  transformed.y+=.048*bend*length(tip)*sin(wind*1.46+tip.x*.77+tip.y);
 `
     : ''
 }
 ${kind === 'Kelp' ? 'transformed.x+=.16*max(position.y,0.)*sin(seconds*1.32+instanceMatrix[3].x+position.z);' : ''}
 ${kind === 'Spray' ? 'transformed.x+=color.r*.83*sin(seconds*1.4+color.b*6.28); transformed.y+=color.r*.38*sin(seconds*2.1+color.g*13.);' : ''}
 ${kind === 'Spume' ? 'transformed.y+=.21*sin(4.2*seconds+position.x*2.14+position.z*1.7);' : ''}
 ${kind === 'Vapor' ? 'transformed.x+=.22*sin(seconds*1.3+position.y*1.6);' : ''}
 ${kind === 'Steam' ? 'transformed.x+=color.g*(.83+.53*sin(seconds+color.b*21.));' : ''}
 ${kind === 'Bunting' ? 'transformed.x+=.18*sin(seconds*2.1+position.y*.86)*max(0.,165.73-position.y);' : ''}
 ${
   kind === 'Floret'
     ? `
  vec3 root=instanceMatrix[3].xyz;
  float phase=dot(root.xz,vec2(.38,.24));
  float sway=sin(phase+1.63*seconds)+.42*sin(phase*1.94+2.3*seconds+root.y);
  float growth=1.-smoothstep(18.,28.,distance(root,cameraPosition));
  transformed.xz+=vec2(.094,.031)*sway*pow(max(0.,position.y),1.7);
  transformed*=growth;
 `
     : ''
 }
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
    Object.assign(shader.uniforms, illumination);
    if (lagoon || kind === 'Ocean') {
      shader.uniforms.shelfDepth = { value: maps.get('Shelf') };
      shader.uniforms.shore = { value: maps.get('Shore') };
    }
    if (kind === 'Land')
      Object.assign(shader.uniforms, {
        beds: { value: maps.get('Beds') },
        hoofCount: shade.count,
        hoofShade: shade.points,
      });
    if (['Harbor', 'Craft', 'Masonry', 'Ashlar', 'Viaduct'].includes(kind))
      shader.uniforms.portLight = { value: maps.get('Spill') };
    if (land) shader.uniforms.pigments = { value: maps.get('pigments') };
    shader.fragmentShader =
      `${native ? 'varying float tintSeed;' : ''}varying vec3 vWorldNormal;\n#define ${kind.toUpperCase()}\n${lagoon ? '#define OCEAN\n' : ''}${atmosphere}\n${land ? ground : wet ? water : ''}\n` +
      // GLTFLoader's MeshStandardMaterial injects STANDARD via material.defines.
      (matte ? `#undef STANDARD\n${T.ShaderLib.lambert.fragmentShader}` : shader.fragmentShader)
        .replace('#include <shadowmap_pars_fragment>', localShadows)
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
 #ifdef HARBOR
  diffuseColor.a=1.;
  if(vMapUv.y*6.>=5.) diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.49,.439,.36),.86);
 #endif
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
