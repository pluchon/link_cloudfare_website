import * as THREE from 'three';
import { createPelicanGltfLoader, pelicanAssetUrl } from '../assets';
import type { Pose } from '../gameplay/stunts';
import { CHARACTERS, type CharacterKind } from './characters';
import { buildRider, type Rider as LegacyRider } from './fallback-rider';
import {
  computeScarfAngles,
  computeSpacePopScale,
  computeVolumePreservingSquash,
  type RiderExpression,
  resolveRiderExpression,
  solveHandlebarGripIK,
} from './rider-animation';

export { CHARACTERS, type CharacterKind, type RiderExpression };

export interface RiderRigInput {
  readonly v: number;
  readonly lean: number;
  readonly spin: number;
  readonly squash: number;
  readonly steer: number;
  readonly grounded: boolean;
  readonly boosting: boolean;
  readonly turbo: boolean;
  readonly blasting: boolean;
  readonly rescue: number;
  /** True when rescuing specifically from falling into deep ocean water (splash & bubbles). */
  readonly waterRescue?: boolean;
  /** Damped vertical landing suspension offset in meters (negative on landing compression). */
  readonly suspensionOffset?: number;
  /** Pouch fullness in [0, 1] from collected fish. */
  readonly fill: number;
  /** Optional celebration state (finish orbit) for starry eyes. */
  readonly celebrating?: boolean;
}

interface GlbRigNodes {
  readonly root: THREE.Object3D;
  readonly wheelF: THREE.Object3D | null;
  readonly wheelB: THREE.Object3D | null;
  readonly crank: THREE.Object3D | null;
  readonly handlebar: THREE.Object3D | null;
  readonly body: THREE.Object3D | null;
  readonly head: THREE.Object3D | null;
  readonly pouch: THREE.Object3D | null;
  readonly wingL: THREE.Object3D | null;
  readonly wingR: THREE.Object3D | null;
  readonly legL: THREE.Object3D | null;
  readonly legR: THREE.Object3D | null;
  // Step 2 expression, scarf & universal space transform attachments
  readonly eyeNormal: THREE.Object3D | null;
  readonly eyeHappy: THREE.Object3D | null;
  readonly eyeStar: THREE.Object3D | null;
  readonly scarf1: THREE.Object3D | null;
  readonly scarf2: THREE.Object3D | null;
  readonly scarf3: THREE.Object3D | null;
  readonly spaceHelmet: THREE.Object3D | null;
  readonly rocketWings: THREE.Object3D | null;
  readonly baseBodyScale: readonly [number, number, number];
  readonly basePouchScale: readonly [number, number, number];
  readonly baseWingLRot: readonly [number, number, number];
  readonly baseWingRRot: readonly [number, number, number];
  readonly baseLegLRotX: number;
  readonly baseLegRRotX: number;
  readonly baseHandlebarRotY: number;
  readonly baseScarf1Rot: readonly [number, number, number];
  readonly baseScarf2Rot: readonly [number, number, number];
  readonly baseScarf3Rot: readonly [number, number, number];
  readonly disposables: Array<{ dispose(): void }>;
}

const WHEEL_RADIUS = 0.36;
const CRANK_GEAR = 2.4;
const BODY_STIFF = 62;
const BODY_DAMP = 9.2;
const SPACE_POP_SECONDS = 0.3;
const REAR_BOOSTER_POP_SECONDS = 0.24;
const DETACHED_BOOSTER_LIFE = 0.85;

const BURST_STAR_COUNT = 16;
const WATER_BUBBLE_COUNT = 14;

const CHARACTER_ALIASES: Readonly<Record<CharacterKind, readonly string[]>> = {
  white: ['rider_white', 'pelican_white', 'white'],
  brown: ['rider_brown', 'pelican_brown', 'brown'],
  pink: ['rider_pink', 'pelican_pink', 'pink'],
  penguin: ['rider_penguin', 'penguin'],
  bear: ['rider_bear', 'polar_bear', 'bear'],
};

let cachedGlbPromise: Promise<THREE.Group | null> | null = null;

function loadRidersGlb(): Promise<THREE.Group | null> {
  if (cachedGlbPromise) return cachedGlbPromise;
  cachedGlbPromise = new Promise((resolve) => {
    const bundle = createPelicanGltfLoader();
    bundle.loader.load(
      pelicanAssetUrl('pelican_riders.glb'),
      (gltf) => {
        bundle.dispose();
        resolve(gltf.scene);
      },
      undefined,
      () => {
        bundle.dispose();
        resolve(null);
      },
    );
  });
  return cachedGlbPromise;
}

function findNodeCaseInsensitive(root: THREE.Object3D, targetName: string): THREE.Object3D | null {
  const exact = root.getObjectByName(targetName);
  if (exact) return exact;
  const lower = targetName.toLowerCase();
  let found: THREE.Object3D | null = null;
  root.traverse((node) => {
    if (found) return;
    const nodeName = node.name.toLowerCase();
    if (nodeName === lower || nodeName.endsWith(`_${lower}`) || nodeName.startsWith(`${lower}.`)) {
      found = node;
    }
  });
  return found;
}

function findCharacterSubtree(scene: THREE.Group, kind: CharacterKind): THREE.Object3D | null {
  const aliases = CHARACTER_ALIASES[kind];
  for (const alias of aliases) {
    const direct = findNodeCaseInsensitive(scene, alias);
    if (direct) return direct;
  }
  return scene.children.length === 1 ? (scene.children[0] ?? null) : null;
}

function enhanceRiderMaterials(
  clonedRoot: THREE.Object3D,
  disposables: Array<{ dispose(): void }>,
): void {
  clonedRoot.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    const lowName = obj.name.toLowerCase();
    const isEye = lowName.includes('eye_');
    const isHelmet = lowName.includes('space_helmet');

    obj.castShadow = !isEye && !isHelmet;
    obj.receiveShadow = false;

    const srcMats = Array.isArray(obj.material) ? obj.material : [obj.material];
    const clonedMats = srcMats.map((m) => {
      const cloned = m.clone();
      disposables.push(cloned);
      if (cloned instanceof THREE.MeshStandardMaterial) {
        const mLow = cloned.name.toLowerCase();
        if (mLow.includes('glass')) {
          cloned.transparent = true;
          cloned.opacity = 0.28;
          cloned.roughness = 0.06;
          cloned.metalness = 0.1;
          cloned.depthWrite = false;
          cloned.side = THREE.FrontSide;
        } else if (mLow.includes('gloss')) {
          cloned.roughness = 0.3;
          cloned.metalness = 0.1;
        } else if (mLow.includes('metal')) {
          cloned.roughness = 0.22;
          cloned.metalness = 0.78;
        } else if (mLow.includes('glow')) {
          cloned.emissiveIntensity = 1.6;
        } else {
          // Soft matte feather/fur with clean anime brightness
          cloned.roughness = 0.72;
          cloned.metalness = 0.0;
        }
      }
      return cloned;
    });
    obj.material = Array.isArray(obj.material) ? clonedMats : (clonedMats[0] ?? obj.material);
  });
}

function bindGlbNodes(clonedRoot: THREE.Object3D): GlbRigNodes {
  const disposables: Array<{ dispose(): void }> = [];
  enhanceRiderMaterials(clonedRoot, disposables);

  const body = findNodeCaseInsensitive(clonedRoot, 'Rider_Body');
  const pouch = findNodeCaseInsensitive(clonedRoot, 'Rider_Pouch');
  const wingL = findNodeCaseInsensitive(clonedRoot, 'Wing_L');
  const wingR = findNodeCaseInsensitive(clonedRoot, 'Wing_R');
  const legL = findNodeCaseInsensitive(clonedRoot, 'Leg_L');
  const legR = findNodeCaseInsensitive(clonedRoot, 'Leg_R');
  const handlebar = findNodeCaseInsensitive(clonedRoot, 'Handlebar');

  const eyeNormal = findNodeCaseInsensitive(clonedRoot, 'Eye_Normal');
  const eyeHappy = findNodeCaseInsensitive(clonedRoot, 'Eye_Happy');
  const eyeStar = findNodeCaseInsensitive(clonedRoot, 'Eye_Star');
  const scarf1 = findNodeCaseInsensitive(clonedRoot, 'Scarf_1');
  const scarf2 = findNodeCaseInsensitive(clonedRoot, 'Scarf_2');
  const scarf3 = findNodeCaseInsensitive(clonedRoot, 'Scarf_3');
  const spaceHelmet = findNodeCaseInsensitive(clonedRoot, 'Space_Helmet');
  const rocketWings = findNodeCaseInsensitive(clonedRoot, 'Rocket_Wings');

  // Default state: Normal eyes visible, Happy/Star eyes & Space gear hidden
  if (eyeNormal) eyeNormal.visible = true;
  if (eyeHappy) eyeHappy.visible = false;
  if (eyeStar) eyeStar.visible = false;
  if (spaceHelmet) {
    spaceHelmet.visible = false;
    spaceHelmet.scale.setScalar(0.001);
  }
  if (rocketWings) {
    rocketWings.visible = false;
    rocketWings.scale.setScalar(0.001);
  }

  return {
    root: clonedRoot,
    wheelF: findNodeCaseInsensitive(clonedRoot, 'Wheel_F'),
    wheelB: findNodeCaseInsensitive(clonedRoot, 'Wheel_B'),
    crank: findNodeCaseInsensitive(clonedRoot, 'Crank'),
    handlebar,
    body,
    head: findNodeCaseInsensitive(clonedRoot, 'Rider_Head'),
    pouch,
    wingL,
    wingR,
    legL,
    legR,
    eyeNormal,
    eyeHappy,
    eyeStar,
    scarf1,
    scarf2,
    scarf3,
    spaceHelmet,
    rocketWings,
    baseBodyScale: body ? [body.scale.x, body.scale.y, body.scale.z] : [1, 1, 1],
    basePouchScale: pouch ? [pouch.scale.x, pouch.scale.y, pouch.scale.z] : [1, 1, 1],
    baseWingLRot: wingL ? [wingL.rotation.x, wingL.rotation.y, wingL.rotation.z] : [0, 0, 0],
    baseWingRRot: wingR ? [wingR.rotation.x, wingR.rotation.y, wingR.rotation.z] : [0, 0, 0],
    baseLegLRotX: legL ? legL.rotation.x : 0,
    baseLegRRotX: legR ? legR.rotation.x : 0,
    baseHandlebarRotY: handlebar ? handlebar.rotation.y : 0,
    baseScarf1Rot: scarf1 ? [scarf1.rotation.x, scarf1.rotation.y, scarf1.rotation.z] : [0, 0, 0],
    baseScarf2Rot: scarf2 ? [scarf2.rotation.x, scarf2.rotation.y, scarf2.rotation.z] : [0, 0, 0],
    baseScarf3Rot: scarf3 ? [scarf3.rotation.x, scarf3.rotation.y, scarf3.rotation.z] : [0, 0, 0],
    disposables,
  };
}

interface StarBurstParticle {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  spin: number;
}

interface WaterBubbleParticle {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  vx: number;
  vy: number;
  vz: number;
  baseScale: number;
}

function createRearBoosterVisual(
  disposables: Array<{ dispose(): void }>,
  withFlame: boolean,
): {
  readonly group: THREE.Group;
  readonly outerFlame: THREE.Mesh | null;
  readonly innerFlame: THREE.Mesh | null;
} {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xfaf6ee,
    roughness: 0.32,
    metalness: 0.08,
  });
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xe24d38,
    roughness: 0.34,
    metalness: 0.08,
  });
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x8d99ab,
    roughness: 0.24,
    metalness: 0.76,
  });
  disposables.push(bodyMat, accentMat, metalMat);

  // Twin slim mounting clamp struts hooking cleanly onto rear axle stays (zero bike frame deformation!)
  const strutGeo = new THREE.CylinderGeometry(0.011, 0.011, 0.24, 6);
  strutGeo.rotateX(Math.PI * 0.36);
  disposables.push(strutGeo);
  for (const sx of [-0.055, 0.055]) {
    const strut = new THREE.Mesh(strutGeo, metalMat);
    strut.position.set(sx, -0.05, -0.14);
    group.add(strut);
  }

  // Streamlined cartoon booster body + coral nose cap + brushed steel nozzle bell (+Z points backward)
  const hullGeo = new THREE.CylinderGeometry(0.072, 0.084, 0.28, 10);
  hullGeo.rotateX(Math.PI / 2);
  const noseGeo = new THREE.ConeGeometry(0.072, 0.11, 10);
  noseGeo.rotateX(-Math.PI / 2);
  const stripeGeo = new THREE.CylinderGeometry(0.086, 0.086, 0.055, 10);
  stripeGeo.rotateX(Math.PI / 2);
  const nozzleGeo = new THREE.CylinderGeometry(0.052, 0.082, 0.085, 10);
  nozzleGeo.rotateX(Math.PI / 2);
  const finGeo = new THREE.BoxGeometry(0.018, 0.095, 0.11);
  disposables.push(hullGeo, noseGeo, stripeGeo, nozzleGeo, finGeo);

  const hull = new THREE.Mesh(hullGeo, bodyMat);
  const nose = new THREE.Mesh(noseGeo, accentMat);
  nose.position.z = -0.195;
  const stripe = new THREE.Mesh(stripeGeo, accentMat);
  stripe.position.z = 0.03;
  const nozzle = new THREE.Mesh(nozzleGeo, metalMat);
  nozzle.position.z = 0.175;
  group.add(hull, nose, stripe, nozzle);

  for (let k = 0; k < 3; k += 1) {
    const ang = (k * Math.PI * 2) / 3;
    const finPivot = new THREE.Group();
    finPivot.rotation.z = ang;
    const fin = new THREE.Mesh(finGeo, accentMat);
    fin.position.set(0, 0.095, 0.09);
    finPivot.add(fin);
    group.add(finPivot);
  }

  let outerFlame: THREE.Mesh | null = null;
  let innerFlame: THREE.Mesh | null = null;
  if (withFlame) {
    const outerGeo = new THREE.ConeGeometry(0.095, 0.62, 10);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.translate(0, 0, 0.31);
    const innerGeo = new THREE.ConeGeometry(0.055, 0.38, 8);
    innerGeo.rotateX(Math.PI / 2);
    innerGeo.translate(0, 0, 0.19);
    const outerMat = new THREE.MeshBasicMaterial({
      color: 0x4ce6ff,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffe978,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    disposables.push(outerGeo, innerGeo, outerMat, innerMat);

    outerFlame = new THREE.Mesh(outerGeo, outerMat);
    outerFlame.position.z = 0.21;
    innerFlame = new THREE.Mesh(innerGeo, innerMat);
    innerFlame.position.z = 0.21;
    group.add(outerFlame, innerFlame);
  }

  return { group, outerFlame, innerFlame };
}

function createStarBurstGeo(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < 8; i += 1) {
    const ang = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? 0.14 : 0.048;
    const x = Math.cos(ang) * r;
    const y = Math.sin(ang) * r;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape);
}

export class PelicanRiderRig {
  readonly group = new THREE.Group();

  private readonly poseGroup = new THREE.Group();
  private readonly leanGroup = new THREE.Group();

  // Lightweight pooled anime star burst particles for Space Transform pop-in
  private readonly burstGroup = new THREE.Group();
  private readonly burstStars: StarBurstParticle[] = [];

  // Lightweight pooled water splash bubbles during cute ocean rescue
  private readonly bubbleGroup = new THREE.Group();
  private readonly waterBubbles: WaterBubbleParticle[] = [];
  private bubbleSpawnTimer = 0;
  private bubbleCursor = 0;

  // Compact rear-axle detachable rocket booster (`input.blasting`) — zero bike deformation!
  private readonly rearBoosterGroup: THREE.Group;
  private readonly rearOuterFlame: THREE.Mesh | null;
  private readonly rearInnerFlame: THREE.Mesh | null;
  private readonly detachedBoosterGroup: THREE.Group;
  private rearBoosterActive = false;
  private rearBoosterPopElapsed = 0;
  private detachedAge = DETACHED_BOOSTER_LIFE;
  private readonly detachedPos = new THREE.Vector3();
  private readonly detachedVel = new THREE.Vector3();
  private readonly detachedRot = new THREE.Euler();
  private readonly tmpWorldPos = new THREE.Vector3();
  private readonly tmpWorldQuat = new THREE.Quaternion();

  private readonly ownedFxDisposables: Array<{ dispose(): void }> = [];

  private kind: CharacterKind;
  private legacyRig: LegacyRider | null = null;
  private glbNodes: GlbRigNodes | null = null;
  private glbScene: THREE.Group | null = null;
  private disposed = false;

  private clock = 0;
  private headLean = 0;
  private bodyPitch = 0;
  private bodyPitchVel = 0;
  private smoothedAccel = 0;
  private lastSpeed = 0;
  private gulpPulse = 0;
  private wasGrounded = true;
  private jumpStretch = 0;
  private currentExpression: RiderExpression = 'normal';

  // Universal Space Transform state (STRICTLY for LaunchStage via setSpaceTransform, NOT Earth rocket item!)
  private forcedSpaceTransform = false;
  private effectiveSpaceActive = false;
  private spacePopElapsed = 0;

  private readonly legacyAdapter = {
    lean: 0,
    spin: 0,
    squash: 0,
    v: 0,
    grounded: true,
    rushing: false,
    finished: false,
    rescue: 0,
  };

  constructor(kind: CharacterKind = 'white') {
    this.kind = kind;
    this.group.add(this.poseGroup);
    this.poseGroup.add(this.leanGroup);

    // 1. Pooled 4-point cartoon star ring for 0.3s Space Transform pop-in
    this.leanGroup.add(this.burstGroup);
    const starGeo = createStarBurstGeo();
    this.ownedFxDisposables.push(starGeo);
    const burstPalette = [0xffe970, 0x8ef5ff, 0xfff8ec];
    for (let i = 0; i < BURST_STAR_COUNT; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: burstPalette[i % burstPalette.length],
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(starGeo, mat);
      mesh.visible = false;
      this.burstGroup.add(mesh);
      this.ownedFxDisposables.push(mat);
      this.burstStars.push({
        mesh,
        mat,
        age: 1,
        life: 0.55,
        vx: 0,
        vy: 0,
        vz: 0,
        spin: 0,
      });
    }

    // 3. Pooled translucent water bubbles & splash droplets for cute ocean rescue
    this.group.add(this.bubbleGroup);
    const bubbleGeo = new THREE.SphereGeometry(0.11, 8, 6);
    this.ownedFxDisposables.push(bubbleGeo);
    for (let i = 0; i < WATER_BUBBLE_COUNT; i += 1) {
      const mat = new THREE.MeshBasicMaterial({
        color: i % 3 === 0 ? 0xffffff : 0x9ef4ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(bubbleGeo, mat);
      mesh.visible = false;
      this.bubbleGroup.add(mesh);
      this.ownedFxDisposables.push(mat);
      this.waterBubbles.push({
        mesh,
        mat,
        age: 1,
        life: 0.55,
        vx: 0,
        vy: 0,
        vz: 0,
        baseScale: 1,
      });
    }

    // 4. Compact rear-mounted cartoon rocket booster + independent detached tumbling booster
    const mounted = createRearBoosterVisual(this.ownedFxDisposables, true);
    this.rearBoosterGroup = mounted.group;
    this.rearOuterFlame = mounted.outerFlame;
    this.rearInnerFlame = mounted.innerFlame;
    this.rearBoosterGroup.position.set(0, 0.44, 0.78);
    this.rearBoosterGroup.visible = false;
    this.leanGroup.add(this.rearBoosterGroup);

    const detached = createRearBoosterVisual(this.ownedFxDisposables, false);
    this.detachedBoosterGroup = detached.group;
    this.detachedBoosterGroup.visible = false;

    // Mount graceful procedural fallback immediately so frame 0 always renders a rider
    this.mountFallback(kind);

    // Asynchronously upgrade to Blender-sculpted `pelican_riders.glb` when available
    void loadRidersGlb().then((scene) => {
      if (this.disposed || !scene) return;
      this.glbScene = scene;
      this.mountGlbVariant(this.kind);
    });
  }

  get character(): CharacterKind {
    return this.kind;
  }

  get usingGlb(): boolean {
    return this.glbNodes !== null;
  }

  get expression(): RiderExpression {
    return this.currentExpression;
  }

  /**
   * Toggle universal Space Transform (`Space_Helmet` + `Rocket_Wings`).
   * Triggers a 0.3s spring overshoot (`0 -> 1.15 -> 1.0`) and star burst ring!
   */
  setSpaceTransform(active: boolean, instant = false): void {
    const changed = active !== this.forcedSpaceTransform;
    this.forcedSpaceTransform = active;
    if (active && (changed || !this.effectiveSpaceActive)) {
      this.effectiveSpaceActive = true;
      this.spacePopElapsed = instant ? SPACE_POP_SECONDS : 0;
      if (!instant) this.triggerStarBurst();
    } else if (!active && instant) {
      this.effectiveSpaceActive = false;
      this.spacePopElapsed = 0;
    }
    if (this.glbNodes) {
      this.applySpaceGearScale(this.glbNodes);
    }
  }

  private triggerStarBurst(): void {
    for (let i = 0; i < this.burstStars.length; i += 1) {
      const st = this.burstStars[i];
      if (!st) continue;
      const ang = (i / this.burstStars.length) * Math.PI * 2 + (i % 2) * 0.14;
      const spd = 2.2 + (i % 3) * 0.7;
      st.age = 0;
      st.life = 0.48 + (i % 3) * 0.08;
      st.vx = Math.cos(ang) * spd;
      st.vy = 0.8 + Math.sin(ang) * spd * 0.75;
      st.vz = ((i % 5) - 2) * 0.35;
      st.spin = (i % 2 === 0 ? 1 : -1) * (4.5 + (i % 3) * 1.5);
      st.mesh.position.set(0, 1.12, 0.05);
      st.mesh.rotation.set(0, 0, ang);
      st.mesh.scale.setScalar(0.95);
      st.mesh.visible = true;
      st.mat.opacity = 1;
    }
  }

  private spawnWaterBubble(): void {
    const b = this.waterBubbles[this.bubbleCursor];
    this.bubbleCursor = (this.bubbleCursor + 1) % this.waterBubbles.length;
    if (!b) return;
    const ang = ((this.bubbleCursor * 53) % 100) * 0.0628;
    const rad = 0.25 + ((this.bubbleCursor * 19) % 10) * 0.055;
    b.age = 0;
    b.life = 0.48 + ((this.bubbleCursor * 17) % 5) * 0.07;
    b.vx = Math.cos(ang) * 1.15;
    b.vy = 2.4 + (this.bubbleCursor % 4) * 0.45;
    b.vz = Math.sin(ang) * 1.15;
    b.baseScale = 0.65 + (this.bubbleCursor % 3) * 0.35;
    b.mesh.position.set(Math.cos(ang) * rad, 0.22, Math.sin(ang) * rad);
    b.mesh.scale.setScalar(b.baseScale);
    b.mesh.visible = true;
    b.mat.opacity = 0.86;
  }

  private detachRearBooster(): void {
    const parentScene = this.group.parent;
    if (!parentScene) return;
    this.rearBoosterGroup.updateWorldMatrix(true, false);
    this.rearBoosterGroup.getWorldPosition(this.tmpWorldPos);
    this.rearBoosterGroup.getWorldQuaternion(this.tmpWorldQuat);

    if (this.detachedBoosterGroup.parent !== parentScene) {
      parentScene.add(this.detachedBoosterGroup);
    }
    this.detachedPos.copy(this.tmpWorldPos);
    // Eject backward (+Z in bike local space) + playful upward hop
    const backDir = new THREE.Vector3(0, 0, 1).applyQuaternion(this.tmpWorldQuat).normalize();
    const sideKick = new THREE.Vector3(1, 0, 0)
      .applyQuaternion(this.tmpWorldQuat)
      .multiplyScalar(1.3);
    this.detachedVel.copy(backDir).multiplyScalar(6.2).add(sideKick);
    this.detachedVel.y += 3.6;

    this.detachedRot.setFromQuaternion(this.tmpWorldQuat);
    this.detachedBoosterGroup.position.copy(this.detachedPos);
    this.detachedBoosterGroup.rotation.copy(this.detachedRot);
    this.detachedBoosterGroup.scale.setScalar(1);
    this.detachedBoosterGroup.visible = true;
    this.detachedAge = 0;
  }

  private clearActiveRig(): void {
    if (this.legacyRig) {
      this.poseGroup.remove(this.legacyRig.group);
      this.legacyRig.dispose();
      this.legacyRig = null;
    }
    if (this.glbNodes) {
      this.leanGroup.remove(this.glbNodes.root);
      for (const item of this.glbNodes.disposables) {
        item.dispose();
      }
      this.glbNodes = null;
    }
  }

  private mountFallback(kind: CharacterKind): void {
    this.clearActiveRig();
    const built = buildRider(kind);
    this.legacyRig = built;
    this.poseGroup.add(built.group);
  }

  private mountGlbVariant(kind: CharacterKind): boolean {
    if (!this.glbScene) return false;
    const template = findCharacterSubtree(this.glbScene, kind);
    if (!template) return false;

    this.clearActiveRig();
    const cloned = template.clone(true);
    cloned.position.set(0, 0, 0);
    cloned.rotation.set(0, 0, 0);
    this.glbNodes = bindGlbNodes(cloned);
    this.applySpaceGearScale(this.glbNodes);
    this.leanGroup.add(cloned);
    return true;
  }

  setCharacter(kind: CharacterKind): void {
    if (this.kind === kind && (this.glbNodes !== null || this.legacyRig !== null)) {
      return;
    }
    this.kind = kind;
    if (!this.mountGlbVariant(kind)) {
      this.mountFallback(kind);
    }
  }

  gulp(): void {
    this.gulpPulse = 1;
    this.legacyRig?.gulp();
  }

  private applySpaceGearScale(nodes: GlbRigNodes): void {
    const visible = this.effectiveSpaceActive && this.spacePopElapsed > 0;
    const popScale = visible
      ? computeSpacePopScale(this.spacePopElapsed / SPACE_POP_SECONDS)
      : 0.001;
    if (nodes.spaceHelmet) {
      nodes.spaceHelmet.visible = visible;
      if (visible) nodes.spaceHelmet.scale.setScalar(popScale);
    }
    if (nodes.rocketWings) {
      nodes.rocketWings.visible = visible;
      if (visible) nodes.rocketWings.scale.setScalar(popScale);
    }
  }

  private updateFxPools(input: RiderRigInput, dt: number): void {
    for (const st of this.burstStars) {
      if (!st.mesh.visible) continue;
      st.age += dt;
      if (st.age >= st.life) {
        st.mesh.visible = false;
        continue;
      }
      const t = st.age / st.life;
      st.mesh.position.x += st.vx * dt;
      st.mesh.position.y += st.vy * dt;
      st.mesh.position.z += st.vz * dt;
      st.mesh.rotation.z += st.spin * dt;
      const sc = (1 - t * 0.6) * (0.9 + Math.sin(t * Math.PI) * 0.45);
      st.mesh.scale.setScalar(Math.max(0.05, sc));
      st.mat.opacity = 1 - t * t;
    }

    // Water rescue splash bubbles
    if (input.waterRescue && input.rescue > 0) {
      this.bubbleSpawnTimer -= dt;
      if (this.bubbleSpawnTimer <= 0) {
        this.bubbleSpawnTimer = 0.038;
        this.spawnWaterBubble();
        this.spawnWaterBubble();
      }
    } else {
      this.bubbleSpawnTimer = 0;
    }

    for (const b of this.waterBubbles) {
      if (!b.mesh.visible) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.mesh.visible = false;
        continue;
      }
      const t = b.age / b.life;
      b.mesh.position.x += b.vx * dt;
      b.mesh.position.y += b.vy * dt;
      b.mesh.position.z += b.vz * dt;
      b.mesh.scale.setScalar(b.baseScale * (1 + t * 0.85));
      b.mat.opacity = 0.85 * (1 - t * t);
    }

    // Independent world-space tumbling & fade-out of detached rear rocket booster
    if (this.detachedAge < DETACHED_BOOSTER_LIFE && this.detachedBoosterGroup.visible) {
      this.detachedAge += dt;
      if (this.detachedAge >= DETACHED_BOOSTER_LIFE) {
        this.detachedBoosterGroup.visible = false;
      } else {
        const u = this.detachedAge / DETACHED_BOOSTER_LIFE;
        this.detachedVel.y -= 16.5 * dt;
        this.detachedPos.addScaledVector(this.detachedVel, dt);
        this.detachedRot.x += 11.5 * dt;
        this.detachedRot.z += 5.4 * dt;
        this.detachedBoosterGroup.position.copy(this.detachedPos);
        this.detachedBoosterGroup.rotation.copy(this.detachedRot);
        const fadeScale = Math.max(0.01, 1 - u * u);
        this.detachedBoosterGroup.scale.setScalar(fadeScale);
      }
    }
  }

  update(input: RiderRigInput, dt: number, pose?: Pose): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    this.clock += safeDt;
    this.gulpPulse += (0 - this.gulpPulse) * Math.min(1, safeDt * 6.5);

    // Apply entrance / celebration stunt pose overlay cleanly
    if (pose) {
      this.poseGroup.position.set(pose.side, pose.lift, pose.back);
      this.poseGroup.rotation.set(pose.pitch, pose.yaw, pose.roll);
    } else {
      this.poseGroup.position.set(0, 0, 0);
      this.poseGroup.rotation.set(0, 0, 0);
    }

    const airborne = !input.grounded || (pose?.airborne ?? false);
    // Detect takeoff transition -> trigger elastic vertical stretch
    if (this.wasGrounded && airborne) {
      this.jumpStretch = 1;
    }
    this.wasGrounded = !airborne;
    this.jumpStretch += (0 - this.jumpStretch) * Math.min(1, safeDt * 7.5);

    // Cute water-splash bobbing overlay during ocean rescue (while keeping hands locked on bars!)
    if (!pose && input.waterRescue && input.rescue > 0) {
      const flutter = Math.sin(this.clock * 24) * 0.16 * Math.min(1, input.rescue * 1.4);
      const splashBob = Math.sin(this.clock * 16) * 0.14;
      this.poseGroup.position.set(0, splashBob, 0);
      this.poseGroup.rotation.set(flutter * 0.5, flutter * 0.4, flutter);
    }

    // 1. Universal Space Transform (`Space_Helmet` + `Rocket_Wings`) — STRICTLY for LaunchStage!
    const wantSpace = this.forcedSpaceTransform;
    if (wantSpace && !this.effectiveSpaceActive) {
      this.effectiveSpaceActive = true;
      this.spacePopElapsed = 0.001;
      this.triggerStarBurst();
    } else if (!wantSpace && this.effectiveSpaceActive) {
      this.effectiveSpaceActive = false;
      this.spacePopElapsed = 0;
    }
    if (this.effectiveSpaceActive) {
      this.spacePopElapsed = Math.min(SPACE_POP_SECONDS, this.spacePopElapsed + safeDt);
    }

    // 2. Compact Rear-Mounted Rocket Booster (`input.blasting`) — pops on at start, detaches & tumbles off at 3s end!
    const wantBooster = input.blasting && !this.forcedSpaceTransform;
    if (wantBooster && !this.rearBoosterActive) {
      this.rearBoosterActive = true;
      this.rearBoosterPopElapsed = 0.001;
      this.rearBoosterGroup.visible = true;
    } else if (!wantBooster && this.rearBoosterActive) {
      this.rearBoosterActive = false;
      this.rearBoosterPopElapsed = 0;
      this.rearBoosterGroup.visible = false;
      this.detachRearBooster();
    }
    if (this.rearBoosterActive) {
      this.rearBoosterPopElapsed = Math.min(
        REAR_BOOSTER_POP_SECONDS,
        this.rearBoosterPopElapsed + safeDt,
      );
      const pop = computeSpacePopScale(this.rearBoosterPopElapsed / REAR_BOOSTER_POP_SECONDS);
      this.rearBoosterGroup.scale.setScalar(Math.max(0.01, pop));
      const pulse = 0.88 + 0.24 * Math.sin(this.clock * 46) + 0.12 * Math.cos(this.clock * 73);
      if (this.rearOuterFlame) {
        this.rearOuterFlame.scale.set(0.95 + (pulse - 1) * 0.35, 0.95 + (pulse - 1) * 0.35, pulse);
      }
      if (this.rearInnerFlame) {
        this.rearInnerFlame.scale.set(1, 1, 0.92 + (pulse - 0.88) * 0.9);
      }
    }

    this.leanGroup.position.y = input.suspensionOffset ?? 0;
    this.leanGroup.rotation.z = -input.lean;
    this.updateFxPools(input, safeDt);

    if (this.glbNodes) {
      this.updateGlbNodes(this.glbNodes, input, safeDt, airborne);
      return;
    }

    if (this.legacyRig) {
      this.legacyAdapter.lean = input.lean;
      this.legacyAdapter.spin = input.spin;
      this.legacyAdapter.squash = input.squash;
      this.legacyAdapter.v = input.v;
      this.legacyAdapter.grounded = !airborne;
      this.legacyAdapter.rushing = input.boosting;
      this.legacyAdapter.finished = false;
      // Keep legacy fallback hands on bars across all states too
      this.legacyAdapter.rescue = 0;
      this.legacyRig.update(this.legacyAdapter, safeDt, input.fill);
    }
  }

  private updateGlbNodes(
    nodes: GlbRigNodes,
    input: RiderRigInput,
    dt: number,
    airborne: boolean,
  ): void {
    const wheelAngle = -input.spin / WHEEL_RADIUS;
    if (nodes.wheelF) nodes.wheelF.rotation.x = wheelAngle;
    if (nodes.wheelB) nodes.wheelB.rotation.x = wheelAngle;

    const crankAngle = -input.spin / CRANK_GEAR;
    if (nodes.crank) nodes.crank.rotation.x = crankAngle;
    if (nodes.legL) {
      nodes.legL.rotation.x = nodes.baseLegLRotX + Math.sin(crankAngle) * 0.42;
    }
    if (nodes.legR) {
      nodes.legR.rotation.x = nodes.baseLegRRotX + Math.sin(crankAngle + Math.PI) * 0.42;
    }

    if (nodes.handlebar) {
      nodes.handlebar.rotation.y = nodes.baseHandlebarRotY - input.steer * 0.28 - input.lean * 0.22;
    }

    if (dt > 0) {
      const instantAccel = (input.v - this.lastSpeed) / dt;
      this.smoothedAccel += (instantAccel - this.smoothedAccel) * Math.min(1, dt * 6);
      this.lastSpeed = input.v;

      const boostTuck = input.boosting || input.turbo ? -0.09 : 0;
      const targetPitch =
        Math.max(-0.22, Math.min(0.24, this.smoothedAccel * 0.022)) +
        boostTuck -
        (airborne ? 0.11 : 0);
      this.bodyPitchVel +=
        (BODY_STIFF * (targetPitch - this.bodyPitch) - BODY_DAMP * this.bodyPitchVel) * dt;
      this.bodyPitch += this.bodyPitchVel * dt;
    }

    // Volume-preserving elastic Squash & Stretch (takeoff stretch + landing squash)
    if (nodes.body) {
      const [bx, by, bz] = nodes.baseBodyScale;
      const el = computeVolumePreservingSquash(input.squash, this.jumpStretch);
      nodes.body.scale.set(bx * el.x, by * el.y, bz * el.z);
      nodes.body.rotation.x = this.bodyPitch;
    }

    // Zero-bone 3-state facial expression switch (`Eye_Normal` / `Eye_Happy` / `Eye_Star`)
    const expr = resolveRiderExpression({
      airborne,
      boosting: input.boosting,
      turbo: input.turbo,
      blasting: input.blasting,
      spaceTransformed: this.effectiveSpaceActive,
      gulpPulse: this.gulpPulse,
      celebrating: input.celebrating ?? false,
    });
    this.currentExpression = expr;
    if (nodes.eyeNormal) nodes.eyeNormal.visible = expr === 'normal';
    if (nodes.eyeHappy) nodes.eyeHappy.visible = expr === 'happy';
    if (nodes.eyeStar) nodes.eyeStar.visible = expr === 'star';

    // 3-segment animated scarf flutter (`Scarf_1` -> `Scarf_2` -> `Scarf_3`)
    const scarf = computeScarfAngles(this.clock, input.v, input.steer, input.lean);
    if (nodes.scarf1) {
      nodes.scarf1.rotation.set(
        nodes.baseScarf1Rot[0] + scarf.pitch[0],
        nodes.baseScarf1Rot[1] + scarf.yaw[0],
        nodes.baseScarf1Rot[2],
      );
    }
    if (nodes.scarf2) {
      nodes.scarf2.rotation.set(
        nodes.baseScarf2Rot[0] + scarf.pitch[1],
        nodes.baseScarf2Rot[1] + scarf.yaw[1],
        nodes.baseScarf2Rot[2],
      );
    }
    if (nodes.scarf3) {
      nodes.scarf3.rotation.set(
        nodes.baseScarf3Rot[0] + scarf.pitch[2],
        nodes.baseScarf3Rot[1] + scarf.yaw[2],
        nodes.baseScarf3Rot[2],
      );
    }

    // Universal Space Transform spring pop-in (`Space_Helmet` + `Rocket_Wings`)
    this.applySpaceGearScale(nodes);

    // Expressive head tilt, look-into-turn, and joyful gulp bob
    this.headLean += (input.lean - this.headLean) * Math.min(1, dt * 5);
    if (nodes.head) {
      nodes.head.rotation.z = (input.lean - this.headLean) * 1.15;
      nodes.head.rotation.y = -input.lean * 0.48;
      nodes.head.rotation.x =
        Math.sin(this.clock * 7) * 0.025 * Math.min(1, input.v / 16) -
        (input.boosting ? 0.16 : 0) +
        this.gulpPulse * (nodes.pouch ? 0.14 : 0.24);
    }

    if (nodes.pouch) {
      const [bx, by, bz] = nodes.basePouchScale;
      const fill = Math.max(0, Math.min(1, input.fill));
      nodes.pouch.scale.set(
        bx * (0.88 + fill * 0.65 + this.gulpPulse * 0.36),
        by * (0.65 + fill * 1.1 + this.gulpPulse * 0.58),
        bz,
      );
    }

    // Closed-form Handlebar Grip IK hard constraint (Spec v2.1 Section 4.1 Iron Law):
    // Both wings / paws remain mathematically locked onto the steered handlebar leather grips
    // across ALL states (pedaling, hard cornering, airborne jumps, landing squash, rocket blast & launch)!
    const handlebarPos: [number, number, number] = nodes.handlebar
      ? [nodes.handlebar.position.x, nodes.handlebar.position.y, nodes.handlebar.position.z]
      : [0, 0.96, -0.44];
    const handlebarYaw = nodes.handlebar ? nodes.handlebar.rotation.y : 0;
    const bodyPos: [number, number, number] = nodes.body
      ? [nodes.body.position.x, nodes.body.position.y, nodes.body.position.z]
      : [0, 0.9, 0.12];
    const bodyScale: [number, number, number] = nodes.body
      ? [nodes.body.scale.x, nodes.body.scale.y, nodes.body.scale.z]
      : [1, 1, 1];
    const tipSpec: readonly [number, number, number] =
      this.kind === 'bear'
        ? [0.5, -0.005, 0.03]
        : this.kind === 'penguin'
          ? [0.52, 0.0, 0.028]
          : [0.53, 0.0, 0.042];

    for (const [side, wingNode] of [
      [1, nodes.wingR],
      [-1, nodes.wingL],
    ] as const) {
      if (!wingNode) continue;
      const ik = solveHandlebarGripIK({
        side,
        handlebarPos,
        handlebarYaw,
        bodyPos,
        bodyPitch: this.bodyPitch,
        bodyScale,
        shoulderInBody: [wingNode.position.x, wingNode.position.y, wingNode.position.z],
        restTipInWing: [side * tipSpec[0], tipSpec[1], tipSpec[2]],
      });
      wingNode.quaternion.set(
        ik.quaternion[0],
        ik.quaternion[1],
        ik.quaternion[2],
        ik.quaternion[3],
      );
      wingNode.scale.setScalar(ik.scale);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.detachedBoosterGroup.removeFromParent();
    this.clearActiveRig();
    for (const item of this.ownedFxDisposables) {
      item.dispose();
    }
    this.ownedFxDisposables.length = 0;
  }
}
