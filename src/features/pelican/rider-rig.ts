import * as THREE from 'three';
import {
  buildRider,
  CHARACTERS,
  type CharacterKind,
  type Rider as LegacyRider,
} from '../../game/pelican/rider';
import type { Pose } from '../../game/pelican/stunts';
import { createPelicanGltfLoader, pelicanAssetUrl } from './assets';

export { CHARACTERS, type CharacterKind };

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
  /** Pouch fullness in [0, 1] from collected fish. */
  readonly fill: number;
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
  readonly baseBodyScaleY: number;
  readonly basePouchScale: readonly [number, number, number];
  readonly baseWingLRot: readonly [number, number, number];
  readonly baseWingRRot: readonly [number, number, number];
  readonly baseLegLRotX: number;
  readonly baseLegRRotX: number;
  readonly baseHandlebarRotY: number;
}

const WHEEL_RADIUS = 0.36;
const CRANK_GEAR = 2.4;
const BODY_STIFF = 60;
const BODY_DAMP = 9;
const HOLD_FORWARD = 1.38;
const HOLD_DOWN = -0.46;
const SPARK_COUNT = 28;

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

function bindGlbNodes(clonedRoot: THREE.Object3D): GlbRigNodes {
  clonedRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      obj.receiveShadow = false;
    }
  });

  const body = findNodeCaseInsensitive(clonedRoot, 'Rider_Body');
  const pouch = findNodeCaseInsensitive(clonedRoot, 'Rider_Pouch');
  const wingL = findNodeCaseInsensitive(clonedRoot, 'Wing_L');
  const wingR = findNodeCaseInsensitive(clonedRoot, 'Wing_R');
  const legL = findNodeCaseInsensitive(clonedRoot, 'Leg_L');
  const legR = findNodeCaseInsensitive(clonedRoot, 'Leg_R');
  const handlebar = findNodeCaseInsensitive(clonedRoot, 'Handlebar');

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
    baseBodyScaleY: body ? body.scale.y : 1,
    basePouchScale: pouch ? [pouch.scale.x, pouch.scale.y, pouch.scale.z] : [1, 1, 1],
    baseWingLRot: wingL ? [wingL.rotation.x, wingL.rotation.y, wingL.rotation.z] : [0, 0, 0],
    baseWingRRot: wingR ? [wingR.rotation.x, wingR.rotation.y, wingR.rotation.z] : [0, 0, 0],
    baseLegLRotX: legL ? legL.rotation.x : 0,
    baseLegRRotX: legR ? legR.rotation.x : 0,
    baseHandlebarRotY: handlebar ? handlebar.rotation.y : 0,
  };
}

export class PelicanRiderRig {
  readonly group = new THREE.Group();

  private readonly poseGroup = new THREE.Group();
  private readonly leanGroup = new THREE.Group();

  // 3D glowing rocket booster jet & trailing spark particles
  private readonly jetGroup = new THREE.Group();
  private readonly jetOuter: THREE.Mesh;
  private readonly jetInner: THREE.Mesh;
  private readonly jetOuterMat: THREE.MeshBasicMaterial;
  private readonly jetInnerMat: THREE.MeshBasicMaterial;
  private readonly sparks: THREE.Points;
  private readonly sparksMat: THREE.PointsMaterial;
  private readonly sparkPos: Float32Array;
  private readonly sparkAge: Float32Array;
  private readonly sparkSeed: Float32Array;
  private readonly ownedJetDisposables: Array<{ dispose(): void }> = [];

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
  private wingSpread = 0;
  private gulpPulse = 0;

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

    // Build 3D rocket booster jet cones + trailing sparks behind rear wheel (+Z is rear)
    this.jetGroup.position.set(0, 0.56, 0.78);
    this.jetGroup.visible = false;
    this.leanGroup.add(this.jetGroup);

    const outerGeo = new THREE.ConeGeometry(0.24, 1.45, 10, 1, true);
    outerGeo.rotateX(Math.PI / 2);
    outerGeo.translate(0, 0, 0.72);
    this.jetOuterMat = new THREE.MeshBasicMaterial({
      color: 0x3ad6ff,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.jetOuter = new THREE.Mesh(outerGeo, this.jetOuterMat);

    const innerGeo = new THREE.ConeGeometry(0.13, 0.95, 8, 1, true);
    innerGeo.rotateX(Math.PI / 2);
    innerGeo.translate(0, 0, 0.48);
    this.jetInnerMat = new THREE.MeshBasicMaterial({
      color: 0xe8fdff,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.jetInner = new THREE.Mesh(innerGeo, this.jetInnerMat);
    this.jetGroup.add(this.jetOuter, this.jetInner);

    this.sparkPos = new Float32Array(SPARK_COUNT * 3);
    this.sparkAge = new Float32Array(SPARK_COUNT);
    this.sparkSeed = new Float32Array(SPARK_COUNT);
    for (let i = 0; i < SPARK_COUNT; i += 1) {
      this.sparkAge[i] = i / SPARK_COUNT;
      this.sparkSeed[i] = ((i * 73 + 17) % 100) / 100;
    }
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparksMat = new THREE.PointsMaterial({
      color: 0x9cf4ff,
      size: 0.16,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.sparks = new THREE.Points(sparkGeo, this.sparksMat);
    this.sparks.frustumCulled = false;
    this.jetGroup.add(this.sparks);
    this.ownedJetDisposables.push(
      outerGeo,
      this.jetOuterMat,
      innerGeo,
      this.jetInnerMat,
      sparkGeo,
      this.sparksMat,
    );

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

  private clearActiveRig(): void {
    if (this.legacyRig) {
      this.poseGroup.remove(this.legacyRig.group);
      this.legacyRig.dispose();
      this.legacyRig = null;
    }
    if (this.glbNodes) {
      this.leanGroup.remove(this.glbNodes.root);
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

  private updateRocketJet(_input: RiderRigInput, _dt: number): void {
    // User requested clean bicycle rear without flames/sparks; speed feel lives in camera damping & rush lines.
    this.jetGroup.visible = false;
  }

  update(input: RiderRigInput, dt: number, pose?: Pose): void {
    const safeDt = Math.max(0, Math.min(0.05, dt));
    this.clock += safeDt;
    this.gulpPulse += (0 - this.gulpPulse) * Math.min(1, safeDt * 7);

    // Apply entrance / celebration stunt pose overlay cleanly
    if (pose) {
      this.poseGroup.position.set(pose.side, pose.lift, pose.back);
      this.poseGroup.rotation.set(pose.pitch, pose.yaw, pose.roll);
    } else {
      this.poseGroup.position.set(0, 0, 0);
      this.poseGroup.rotation.set(0, 0, 0);
    }

    const airborne = !input.grounded || (pose?.airborne ?? false);
    this.leanGroup.rotation.z = -input.lean;
    this.updateRocketJet(input, safeDt);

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
      this.legacyAdapter.rescue = input.rescue;
      this.legacyRig.update(
        this.legacyAdapter as unknown as Parameters<LegacyRider['update']>[0],
        safeDt,
        input.fill,
      );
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

      const targetPitch =
        Math.max(-0.2, Math.min(0.24, this.smoothedAccel * 0.022)) - (airborne ? 0.1 : 0);
      this.bodyPitchVel +=
        (BODY_STIFF * (targetPitch - this.bodyPitch) - BODY_DAMP * this.bodyPitchVel) * dt;
      this.bodyPitch += this.bodyPitchVel * dt;
    }

    if (nodes.body) {
      nodes.body.scale.y = nodes.baseBodyScaleY * (1 - input.squash * 0.18);
      nodes.body.rotation.x = this.bodyPitch;
    }

    this.headLean += (input.lean - this.headLean) * Math.min(1, dt * 5);
    if (nodes.head) {
      nodes.head.rotation.z = (input.lean - this.headLean) * 1.15;
      nodes.head.rotation.y = -input.lean * 0.48;
      nodes.head.rotation.x =
        Math.sin(this.clock * 7) * 0.02 * Math.min(1, input.v / 16) -
        (input.boosting ? 0.2 : 0) +
        (nodes.pouch ? 0 : this.gulpPulse * 0.22);
    }

    if (nodes.pouch) {
      const [bx, by, bz] = nodes.basePouchScale;
      const fill = Math.max(0, Math.min(1, input.fill));
      nodes.pouch.scale.set(
        bx * (0.88 + fill * 0.65 + this.gulpPulse * 0.32),
        by * (0.65 + fill * 1.1 + this.gulpPulse * 0.55),
        bz,
      );
    }

    // Cosmetic wing-spread while airborne (exact original rider.ts feel)
    const spreadTarget = airborne ? 1 : 0;
    this.wingSpread += (spreadTarget - this.wingSpread) * Math.min(1, dt * 9);
    const flap =
      input.rescue > 0
        ? Math.sin(this.clock * 22) * 0.55
        : airborne
          ? Math.sin(this.clock * 16) * 0.18
          : 0;

    const airLift = this.kind === 'bear' ? 0.85 : 0.18;
    const reach = HOLD_FORWARD * (1 - this.wingSpread * (this.kind === 'bear' ? 0.65 : 1));
    const dihedral = HOLD_DOWN * (1 - this.wingSpread) + airLift * this.wingSpread + flap;

    if (nodes.wingR) {
      nodes.wingR.rotation.set(
        nodes.baseWingRRot[0],
        nodes.baseWingRRot[1] + reach,
        nodes.baseWingRRot[2] + dihedral,
      );
    }
    if (nodes.wingL) {
      nodes.wingL.rotation.set(
        nodes.baseWingLRot[0],
        nodes.baseWingLRot[1] - reach,
        nodes.baseWingLRot[2] - dihedral,
      );
    }
  }

  dispose(): void {
    this.disposed = true;
    this.clearActiveRig();
    for (const item of this.ownedJetDisposables) {
      item.dispose();
    }
    this.ownedJetDisposables.length = 0;
  }
}
