import * as THREE from 'three';
import { buildNeighbourhood } from './neighbourhood';
import { AZIMUTH_LABELS, STAR_NODES } from './nodes';
import anchorFragment from './shaders/anchor.frag.glsl?raw';
import anchorVertex from './shaders/anchor.vert.glsl?raw';
import galaxyDiscFragment from './shaders/galaxyDisc.frag.glsl?raw';
import galaxyDiscVertex from './shaders/galaxyDisc.vert.glsl?raw';
import gridFragment from './shaders/grid.frag.glsl?raw';
import gridVertex from './shaders/grid.vert.glsl?raw';
import stalkFragment from './shaders/stalk.frag.glsl?raw';
import stalkVertex from './shaders/stalk.vert.glsl?raw';
import { createSurvey } from './survey/field';

export interface MiniPoint {
  x: number;
  y: number;
  z: number;
  color: string;
}

export function buildStarMap(lite: boolean, retry?: HTMLButtonElement) {
  const activeNodes = STAR_NODES;
  const miniPoints: MiniPoint[] = [];
  const group = new THREE.Group();
  group.visible = false;

  // 1. 黄金分割天球测绘盘（φ 递推环 + 黄金对数螺线 + 正五边形构造弦 + 黄金测角指针）
  const gridUniforms = {
    uOpacity: { value: 0 },
    uTime: { value: 0 },
  };
  const gridGeo = new THREE.CircleGeometry(255, 64);
  gridGeo.rotateX(-Math.PI / 2);
  const gridMat = new THREE.ShaderMaterial({
    vertexShader: gridVertex,
    fragmentShader: gridFragment,
    uniforms: gridUniforms,
    defines: lite ? { LITE: '' } : {},
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const gridMesh = new THREE.Mesh(gridGeo, gridMat);
  gridMesh.frustumCulled = false;
  group.add(gridMesh);

  const survey = createSurvey(group, miniPoints, retry);
  const neighbourhood = buildNeighbourhood(lite);
  group.add(neighbourhood.group);
  // Four navigation objects are independent of the measured field.
  interface GalaxyDef {
    pos: [number, number, number];
    size: number;
    euler: [number, number, number];
    core: string;
    arm: string;
    rim: string;
    type: 0 | 1 | 2 | 3;
    seed: number;
  }

  const galaxyDefs: GalaxyDef[] = [
    {
      pos: STAR_NODES[1].position,
      size: 15.0,
      euler: [-Math.PI * 0.32, -0.24, 0.32],
      core: '#ecfff5',
      arm: '#6ee7b7',
      rim: '#93c5fd',
      type: 2,
      seed: 0.31,
    },
    {
      pos: STAR_NODES[2].position,
      size: 14.5,
      euler: [-Math.PI * 0.23, 0.3, -0.22],
      core: '#fff2f8',
      arm: '#ff88be',
      rim: '#c2a6ff',
      type: 0,
      seed: 0.47,
    },
    {
      pos: STAR_NODES[3].position,
      size: 13.8,
      euler: [-Math.PI * 0.39, -0.28, -0.18],
      core: '#fff2e4',
      arm: '#ff9671',
      rim: '#a5b4fc',
      type: 3,
      seed: 0.65,
    },
    {
      pos: STAR_NODES[4].position,
      size: 14.5,
      euler: [-Math.PI * 0.36, -0.34, 0.25],
      core: '#fff7de',
      arm: '#62e0ff',
      rim: '#ffd086',
      type: 1,
      seed: 0.83,
    },
  ];

  const vCol = new THREE.Color();
  const instCount = galaxyDefs.length;
  const instGeo = new THREE.CircleGeometry(0.5, 16);
  const instCore = new Float32Array(instCount * 3);
  const instArm = new Float32Array(instCount * 3);
  const instRim = new Float32Array(instCount * 3);
  const instType = new Float32Array(instCount);
  const instSeed = new Float32Array(instCount);

  for (let i = 0; i < instCount; i++) {
    const g = galaxyDefs[i];
    const i3 = i * 3;
    vCol.set(g.core);
    instCore[i3] = vCol.r;
    instCore[i3 + 1] = vCol.g;
    instCore[i3 + 2] = vCol.b;
    vCol.set(g.arm);
    instArm[i3] = vCol.r;
    instArm[i3 + 1] = vCol.g;
    instArm[i3 + 2] = vCol.b;
    vCol.set(g.rim);
    instRim[i3] = vCol.r;
    instRim[i3 + 1] = vCol.g;
    instRim[i3 + 2] = vCol.b;
    instType[i] = g.type;
    instSeed[i] = g.seed;
  }

  instGeo.setAttribute('aInstCore', new THREE.InstancedBufferAttribute(instCore, 3));
  instGeo.setAttribute('aInstArm', new THREE.InstancedBufferAttribute(instArm, 3));
  instGeo.setAttribute('aInstRim', new THREE.InstancedBufferAttribute(instRim, 3));
  instGeo.setAttribute('aInstType', new THREE.InstancedBufferAttribute(instType, 1));
  instGeo.setAttribute('aInstSeed', new THREE.InstancedBufferAttribute(instSeed, 1));

  const instUniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const instMat = new THREE.ShaderMaterial({
    vertexShader: galaxyDiscVertex,
    fragmentShader: galaxyDiscFragment,
    uniforms: instUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const galaxyInstanced = new THREE.InstancedMesh(instGeo, instMat, instCount);
  galaxyInstanced.frustumCulled = false;

  const dummyObj = new THREE.Object3D();
  for (let i = 0; i < instCount; i++) {
    const g = galaxyDefs[i];
    dummyObj.position.set(...g.pos);
    dummyObj.rotation.set(...g.euler);
    // Navigation discs are enlarged symbols. Their centres stay aligned with the tags.
    dummyObj.scale.setScalar(g.size * (lite ? 2.5 : 2.7));
    dummyObj.updateMatrix();
    galaxyInstanced.setMatrixAt(i, dummyObj.matrix);
  }
  galaxyInstanced.instanceMatrix.needsUpdate = true;
  group.add(galaxyInstanced);

  const mainStalkPos: number[] = [];
  const mainStalkTop: number[] = [];
  const mainStalkCol: number[] = [];
  const ringPosList: [number, number, number, string, boolean][] = [];

  const tmpCol = new THREE.Color();
  for (const node of activeNodes) {
    const [x, y, z] = node.position;
    tmpCol.set(node.color);
    if (Math.abs(y) > 0.2) {
      mainStalkPos.push(x, y, z, x, 0, z);
      mainStalkTop.push(1, 0);
      mainStalkCol.push(tmpCol.r, tmpCol.g, tmpCol.b, tmpCol.r, tmpCol.g, tmpCol.b);
      ringPosList.push([x, 0, z, node.color, true]);
    }
  }

  const makeStalkMesh = (
    posArr: number[],
    topArr: number[],
    colArr: number[],
    baseAlpha: number,
  ) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    geo.setAttribute('aTop', new THREE.Float32BufferAttribute(topArr, 1));
    geo.setAttribute('aColor', new THREE.Float32BufferAttribute(colArr, 3));
    const uniforms = {
      uOpacity: { value: 0 },
      uTime: { value: 0 },
      uBaseAlpha: { value: baseAlpha },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: stalkVertex,
      fragmentShader: stalkFragment,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const lines = new THREE.LineSegments(geo, mat);
    lines.frustumCulled = false;
    return { geo, mat, uniforms, lines };
  };

  const mainStalk = makeStalkMesh(mainStalkPos, mainStalkTop, mainStalkCol, 0.56);
  group.add(mainStalk.lines);

  const anchorCount = ringPosList.length;
  const anchorGeo = new THREE.PlaneGeometry(1, 1);
  anchorGeo.rotateX(-Math.PI / 2);
  const anchorColors = new Float32Array(anchorCount * 3);
  const anchorMains = new Float32Array(anchorCount);
  for (let i = 0; i < anchorCount; i++) {
    const [, , , color, isMain] = ringPosList[i];
    tmpCol.set(color);
    const i3 = i * 3;
    anchorColors[i3] = tmpCol.r;
    anchorColors[i3 + 1] = tmpCol.g;
    anchorColors[i3 + 2] = tmpCol.b;
    anchorMains[i] = isMain ? 1 : 0;
  }
  anchorGeo.setAttribute('aAnchorColor', new THREE.InstancedBufferAttribute(anchorColors, 3));
  anchorGeo.setAttribute('aAnchorMain', new THREE.InstancedBufferAttribute(anchorMains, 1));

  const anchorUniforms = {
    uOpacity: { value: 0 },
    uTime: { value: 0 },
  };
  const anchorMat = new THREE.ShaderMaterial({
    vertexShader: anchorVertex,
    fragmentShader: anchorFragment,
    uniforms: anchorUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const anchorMesh = new THREE.InstancedMesh(anchorGeo, anchorMat, anchorCount);
  anchorMesh.frustumCulled = false;
  const anchorDummy = new THREE.Object3D();
  for (let i = 0; i < anchorCount; i++) {
    const [x, , z, , isMain] = ringPosList[i];
    anchorDummy.position.set(x, 0.08, z);
    // 让每个垂足本地 +X 轴严格朝向中心基地 [0, 0, 0]，使双翼卡钳自然贴合星盘极坐标方向
    anchorDummy.rotation.set(0, Math.atan2(z, -x), 0);
    anchorDummy.scale.setScalar(isMain ? 12.5 : 4.2);
    anchorDummy.updateMatrix();
    anchorMesh.setMatrixAt(i, anchorDummy.matrix);
  }
  anchorMesh.instanceMatrix.needsUpdate = true;
  group.add(anchorMesh);

  const polarDots = AZIMUTH_LABELS.map((item) => item.position);

  function update(
    opacity: number,
    time: number,
    pixelRatio: number,
    u: number,
    ly: number,
    distance: number,
  ) {
    const clamped = opacity * THREE.MathUtils.smoothstep(u, 0.69, 0.87);
    group.visible = u > 0.22;
    if (!group.visible) return;
    const localDistance = distance / group.scale.x;
    neighbourhood.update(ly, localDistance, pixelRatio);
    survey.update(u, localDistance, pixelRatio, lite);
    gridUniforms.uOpacity.value = clamped * 0.28;
    gridUniforms.uTime.value = time;
    mainStalk.uniforms.uOpacity.value = clamped * 0.6;
    mainStalk.uniforms.uTime.value = time;
    instUniforms.uTime.value = time;
    instUniforms.uOpacity.value = clamped;
    anchorUniforms.uOpacity.value = clamped;
    anchorUniforms.uTime.value = time;
  }

  const dispose = () => {
    gridGeo.dispose();
    gridMat.dispose();
    survey.dispose();
    neighbourhood.dispose();
    galaxyInstanced.dispose();
    anchorMesh.dispose();
    instGeo.dispose();
    instMat.dispose();
    mainStalk.geo.dispose();
    mainStalk.mat.dispose();
    anchorGeo.dispose();
    anchorMat.dispose();
  };

  return { group, polarDots, miniPoints, update, warm: survey.warm, dispose };
}
