import * as THREE from 'three';
import type { PelicanRiderRig } from '../rider/rider-rig';
import { evaluateLaunchTimeline } from './launch-timeline';
import type { StageModule, StageTransition } from './stage-director';

export interface LaunchEnterPayload {
  readonly originPos: readonly [number, number, number];
  readonly forwardDir: readonly [number, number, number];
  readonly rightDir: readonly [number, number, number];
  readonly yaw: number;
  readonly entrySpeed: number;
  readonly fishFill: number;
}

export interface LaunchUpdateInput {
  readonly paused: boolean;
}

export interface LaunchStageHost {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly riderRig: PelicanRiderRig;
  readonly reducedMotion: boolean;
  readonly onSetWhiteout: (alpha: number) => void;
  readonly onSetCloudMuffle?: (amount: number) => void;
  readonly onPlayIgnition: () => void;
  /** Invoked once at 600m cloud white-flash peak to hard-dispose ground Island & Bridge VRAM. */
  readonly onPeakWhiteoutDisposeIsland: () => void;
  readonly onUpdateWorldBackdrop?: (
    riderPos: readonly [number, number, number],
    camPos: readonly [number, number, number],
    dt: number,
    elapsed: number,
  ) => void;
}

interface TrailPuff {
  readonly mesh: THREE.Mesh;
  readonly vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

const TRAIL_PUFF_COUNT = 26;
const CLOUD_DECK_COUNT = 14;

/**
 * Offshore Launch Stage (`LaunchStage`):
 * 1. Instant Space_Helmet (transparent visor showing facial expression) + Rocket_Wings 0.3s spring pop-in
 *    with hands/wingtips locked firmly onto handlebar grips via `PelicanRiderRig`.
 * 2. Brilliant blue-gold twin thruster plumes & unobstructed upward-angled tracking camera watching
 *    Island 2's 204m snow peak & midnight ocean shrink below.
 * 3. Pierces the 600m dense white cloud deck -> 1.5s full-screen translucent white flash + lowpass engine fade;
 *    at peak white-flash frame, hard-disposes ground geometry/materials/BVH trees before handing off to `space`.
 */
export class LaunchStage implements StageModule<LaunchUpdateInput, LaunchEnterPayload> {
  readonly id = 'launch' as const;

  private readonly host: LaunchStageHost;
  private readonly fxGroup = new THREE.Group();
  private readonly disposables: Array<{ dispose(): void }> = [];

  private readonly origin = new THREE.Vector3();
  private readonly forward = new THREE.Vector3(1, 0, 0);
  private readonly right = new THREE.Vector3(0, 0, 1);
  private yaw = 0;
  private fishFill = 0;

  private elapsed = 0;
  private spin = 0;
  private puffSpawnAccum = 0;
  private puffCursor = 0;
  private ignitionPlayed = false;
  private islandDisposedAtPeak = false;
  private active = false;
  private disposed = false;

  private plumeGroup: THREE.Group | null = null;
  private plumeOuterL: THREE.Mesh | null = null;
  private plumeOuterR: THREE.Mesh | null = null;
  private plumeCoreL: THREE.Mesh | null = null;
  private plumeCoreR: THREE.Mesh | null = null;
  private readonly puffs: TrailPuff[] = [];

  private readonly tmpRiderPos = new THREE.Vector3();
  private readonly tmpCamPos = new THREE.Vector3();
  private readonly tmpLookTarget = new THREE.Vector3();
  private readonly tmpTailWorld = new THREE.Vector3();
  private readonly tmpLocalTail = new THREE.Vector3();

  constructor(host: LaunchStageHost) {
    this.host = host;
    this.fxGroup.name = 'Pelican_LaunchStage_FX';
  }

  enter(payload?: LaunchEnterPayload): void {
    if (this.disposed) return;

    const p = payload ?? {
      originPos: [1448, 20.6, -22] as const,
      forwardDir: [1, 0, 0] as const,
      rightDir: [0, 0, 1] as const,
      yaw: -Math.PI * 0.5,
      entrySpeed: 40,
      fishFill: 0.5,
    };

    this.origin.set(p.originPos[0], p.originPos[1], p.originPos[2]);
    this.forward.set(p.forwardDir[0], 0, p.forwardDir[2]).normalize();
    if (this.forward.lengthSq() < 0.01) this.forward.set(1, 0, 0);
    this.right.set(p.rightDir[0], 0, p.rightDir[2]).normalize();
    if (this.right.lengthSq() < 0.01) this.right.set(-this.forward.z, 0, this.forward.x);

    this.yaw = p.yaw;
    this.fishFill = p.fishFill;
    this.elapsed = 0;
    this.spin = 0;
    this.puffSpawnAccum = 0;
    this.puffCursor = 0;
    this.ignitionPlayed = false;
    this.islandDisposedAtPeak = false;
    this.active = true;

    this.buildFx();
    this.host.scene.add(this.fxGroup);

    // 0.3s spring pop-in of Space_Helmet (transparent visor) + Rocket_Wings!
    this.host.riderRig.setSpaceTransform(true);
    this.host.onSetWhiteout(0);
  }

  update(dt: number, input: LaunchUpdateInput): StageTransition | null {
    if (!this.active || this.disposed) return null;
    if (input.paused) return null;

    const safeDt = Math.min(0.05, Math.max(0, dt));
    this.elapsed += safeDt;
    const sample = evaluateLaunchTimeline(this.elapsed, this.host.reducedMotion);

    if (!this.ignitionPlayed && sample.exhaust >= 0.22) {
      this.ignitionPlayed = true;
      this.host.onPlayIgnition();
    }

    // 1. Skyward ascent trajectory
    this.tmpRiderPos
      .copy(this.origin)
      .addScaledVector(this.forward, sample.forwardMeters)
      .setY(this.origin.y + sample.altitudeMeters);

    const riderGroup = this.host.riderRig.group;
    riderGroup.position.copy(this.tmpRiderPos);
    riderGroup.rotation.order = 'YXZ';
    const subtleBank = Math.sin(this.elapsed * 2.1) * 0.045 * sample.exhaust;
    riderGroup.rotation.set(sample.pitchRad, this.yaw, subtleBank);

    const wheelSpinSpeed = Math.max(4, 34 * (1 - sample.progress * 0.8));
    this.spin += wheelSpinSpeed * safeDt;
    // Keep blasting: false here so ONLY the twin Space Rocket_Wings fire (not the earth rear booster),
    // while hands/wingtips remain locked firmly onto handlebar grips!
    this.host.riderRig.update(
      {
        v: 44 + sample.exhaust * 18,
        lean: subtleBank,
        spin: this.spin,
        squash: 0,
        steer: 0,
        grounded: false,
        boosting: true,
        turbo: true,
        blasting: false,
        rescue: 0,
        fill: this.fishFill,
        celebrating: false,
      },
      safeDt,
    );

    // 2. Blue-gold twin rocket plumes & starlight trail
    this.updatePlumesAndTrail(safeDt, sample.exhaust);

    // 3. Guaranteed unobstructed upward-angled camera trajectory (strictly above ramp & ocean!)
    this.tmpCamPos
      .copy(this.tmpRiderPos)
      .addScaledVector(this.forward, -sample.camBackMeters)
      .addScaledVector(this.right, sample.camSideMeters);
    const minSafeCamY = Math.max(8.5, this.origin.y + 1.8);
    this.tmpCamPos.y = Math.max(minSafeCamY, this.tmpRiderPos.y + sample.camHeightMeters);

    if (sample.shakeAmp > 0.001) {
      this.tmpCamPos.x += Math.sin(this.elapsed * 62) * sample.shakeAmp;
      this.tmpCamPos.y += Math.cos(this.elapsed * 51) * sample.shakeAmp * 0.65;
    }

    this.tmpLookTarget
      .copy(this.tmpRiderPos)
      .addScaledVector(this.forward, 4.2)
      .setY(this.tmpRiderPos.y + 1.6);

    this.host.camera.position.copy(this.tmpCamPos);
    this.host.camera.lookAt(this.tmpLookTarget);
    if (Math.abs(this.host.camera.fov - sample.fovDeg) > 0.05) {
      this.host.camera.fov = sample.fovDeg;
      this.host.camera.updateProjectionMatrix();
    }

    // 4. Sync shrinking ocean & island backdrop until 600m peak whiteout disposes it
    if (!this.islandDisposedAtPeak) {
      this.host.onUpdateWorldBackdrop?.(
        [this.tmpRiderPos.x, this.tmpRiderPos.y, this.tmpRiderPos.z],
        [this.tmpCamPos.x, this.tmpCamPos.y, this.tmpCamPos.z],
        safeDt,
        this.elapsed,
      );
    }

    // 5. 600m cloud deck lowpass muffle + 1.5s full-screen white flash + peak VRAM hard disposal
    this.host.onSetCloudMuffle?.(sample.cloudMuffle);
    this.host.onSetWhiteout(sample.whiteout);
    if (sample.shouldDisposeIsland && !this.islandDisposedAtPeak) {
      this.islandDisposedAtPeak = true;
      this.host.onPeakWhiteoutDisposeIsland();
    }

    if (sample.completed) {
      this.active = false;
      return {
        next: 'space',
        disposePrevious: true,
        payload: {
          altitudeMeters: sample.altitudeMeters,
          earthChapterCompleted: true,
        },
      };
    }

    return null;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.active = false;

    if (this.plumeGroup?.parent) {
      this.plumeGroup.parent.remove(this.plumeGroup);
    }
    this.plumeGroup = null;
    this.plumeOuterL = null;
    this.plumeOuterR = null;
    this.plumeCoreL = null;
    this.plumeCoreR = null;
    this.puffs.length = 0;

    if (this.fxGroup.parent) {
      this.fxGroup.parent.remove(this.fxGroup);
    }
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
  }

  private buildFx(): void {
    if (this.plumeGroup) return;

    // Brilliant blue-gold twin rocket plumes behind `Rocket_Wings`
    const plumeGroup = new THREE.Group();
    plumeGroup.name = 'Launch_TwinPlumes';
    const outerGeo = new THREE.ConeGeometry(0.3, 2.7, 10, 1, true);
    outerGeo.rotateX(Math.PI * 0.5);
    outerGeo.translate(0, 0, 1.35);
    const coreGeo = new THREE.ConeGeometry(0.15, 1.9, 10, 1, true);
    coreGeo.rotateX(Math.PI * 0.5);
    coreGeo.translate(0, 0, 0.95);
    const outerMat = new THREE.MeshBasicMaterial({
      color: '#4de4ff',
      transparent: true,
      opacity: 0.86,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const coreMat = new THREE.MeshBasicMaterial({
      color: '#ffefc2',
      transparent: true,
      opacity: 0.98,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.disposables.push(outerGeo, coreGeo, outerMat, coreMat);

    const makeCone = (geo: THREE.BufferGeometry, mat: THREE.Material, sideSign: number) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(sideSign * 0.44, 0.72, 1.02);
      m.visible = false;
      plumeGroup.add(m);
      return m;
    };
    this.plumeOuterL = makeCone(outerGeo, outerMat, -1);
    this.plumeOuterR = makeCone(outerGeo, outerMat, 1);
    this.plumeCoreL = makeCone(coreGeo, coreMat, -1);
    this.plumeCoreR = makeCone(coreGeo, coreMat, 1);

    this.host.riderRig.group.add(plumeGroup);
    this.plumeGroup = plumeGroup;

    // Pooled starlight exhaust puffs
    const puffGeo = new THREE.IcosahedronGeometry(0.55, 1);
    const puffMat = new THREE.MeshBasicMaterial({
      color: '#eaf7ff',
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.disposables.push(puffGeo, puffMat);
    for (let i = 0; i < TRAIL_PUFF_COUNT; i += 1) {
      const mesh = new THREE.Mesh(puffGeo, puffMat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.fxGroup.add(mesh);
      this.puffs.push({ mesh, vel: new THREE.Vector3(), age: 1, maxAge: 0.75 });
    }

    // 600m dense white cloud deck clusters (380m..630m altitude) pierced right at white-flash onset
    const cloudGeo = new THREE.IcosahedronGeometry(18, 1);
    const cloudMat = new THREE.MeshBasicMaterial({
      color: '#fcfdff',
      transparent: true,
      opacity: 0.56,
      depthWrite: false,
    });
    this.disposables.push(cloudGeo, cloudMat);

    for (let i = 0; i < CLOUD_DECK_COUNT; i += 1) {
      const frac = i / (CLOUD_DECK_COUNT - 1);
      const fwd = 142 + frac * 54;
      const alt = 385 + frac * 245;
      const angle = i * 2.25;
      const radial = 16 + (i % 3) * 14;
      const cloud = new THREE.Mesh(cloudGeo, cloudMat);
      cloud.position
        .copy(this.origin)
        .addScaledVector(this.forward, fwd)
        .addScaledVector(this.right, Math.cos(angle) * radial);
      cloud.position.y += alt;
      cloud.scale.set(1.8 + (i % 3) * 0.5, 0.5, 1.5 + ((i + 1) % 3) * 0.4);
      this.fxGroup.add(cloud);
    }
  }

  private updatePlumesAndTrail(dt: number, exhaust: number): void {
    const show = exhaust > 0.04;
    const flicker = 0.88 + Math.sin(this.elapsed * 58) * 0.14;
    const outerScaleZ = Math.max(0.05, exhaust * 1.4 * flicker);
    const coreScaleZ = Math.max(0.05, exhaust * 1.2 * (1.06 - (flicker - 0.88)));

    for (const m of [this.plumeOuterL, this.plumeOuterR]) {
      if (!m) continue;
      m.visible = show;
      m.scale.set(0.85 + exhaust * 0.35, 0.85 + exhaust * 0.35, outerScaleZ);
    }
    for (const m of [this.plumeCoreL, this.plumeCoreR]) {
      if (!m) continue;
      m.visible = show;
      m.scale.set(0.8 + exhaust * 0.25, 0.8 + exhaust * 0.25, coreScaleZ);
    }

    if (show && !this.host.reducedMotion) {
      this.puffSpawnAccum += dt * (18 + exhaust * 22);
      this.host.riderRig.group.updateMatrixWorld();
      while (this.puffSpawnAccum >= 1) {
        this.puffSpawnAccum -= 1;
        const puff = this.puffs[this.puffCursor];
        this.puffCursor = (this.puffCursor + 1) % this.puffs.length;
        if (!puff) continue;
        const side = this.puffCursor % 2 === 0 ? -0.44 : 0.44;
        this.tmpLocalTail.set(side, 0.65, 1.45);
        this.tmpTailWorld
          .copy(this.tmpLocalTail)
          .applyMatrix4(this.host.riderRig.group.matrixWorld);
        puff.mesh.position.copy(this.tmpTailWorld);
        puff.vel
          .copy(this.forward)
          .multiplyScalar(-10)
          .addScaledVector(this.right, (Math.random() - 0.5) * 4.5);
        puff.vel.y = -14 - Math.random() * 8;
        puff.age = 0;
        puff.maxAge = 0.55 + Math.random() * 0.35;
        puff.mesh.visible = true;
      }
    }

    for (const puff of this.puffs) {
      if (!puff.mesh.visible) continue;
      puff.age += dt;
      if (puff.age >= puff.maxAge) {
        puff.mesh.visible = false;
        continue;
      }
      const u = puff.age / puff.maxAge;
      puff.mesh.position.addScaledVector(puff.vel, dt);
      const s = 0.55 + u * 2.4;
      puff.mesh.scale.setScalar(s * (1 - u * 0.35));
    }
  }
}
