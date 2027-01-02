import { describe, expect, it } from 'vitest';
import {
  type Bounds,
  condenseDewBlob,
  createWorld,
  launchIntoWell,
  makeBlob,
  predictLanding,
  radiusOf,
  setVelocity,
  step,
  topOf,
  velocity,
} from './physics';
import {
  DEW_CONDENSE_VALUE,
  DEW_VALUE,
  TRAY_BOTTOM,
  TRAY_TOP,
  WELL_BOTTOM,
  WELL_TOP,
} from './rules';

const DT = 1 / 120;

function makeTestBounds(width = 420): Bounds {
  return {
    trayL: 10,
    trayR: width - 10,
    trayTop: TRAY_TOP,
    trayBottom: TRAY_BOTTOM,
    wellL: 10,
    wellR: width - 10,
    wellTop: WELL_TOP,
    wellBottom: WELL_BOTTOM,
  };
}

describe('jelly soft-body physics', () => {
  it('keeps tray-capped 64 fitting inside tray height while 2048 grows large enough to fill the well', () => {
    const trayHeight = TRAY_BOTTOM - TRAY_TOP;
    expect(radiusOf(6) * 2).toBeLessThan(trayHeight - 8);
    expect(radiusOf(11) * 2).toBeGreaterThan(190);
  });

  it('rebounds small jellies off well walls much livelier than heavy jellies and counts valid bounces once', () => {
    let lightBounces = 0;
    const lightWorld = createWorld(makeTestBounds(420), {
      canMerge: () => true,
      onMerge: () => {},
      onWallBounce: () => {
        lightBounces++;
      },
    });
    const light = makeBlob(2, 48, 260, 'tray');
    launchIntoWell(light, -520, 0, 'high', DT);
    lightWorld.blobs.push(light);

    const heavyWorld = createWorld(makeTestBounds(420), {
      canMerge: () => true,
      onMerge: () => {},
    });
    const heavy = makeBlob(512, 100, 260, 'tray');
    launchIntoWell(heavy, -520, 0, 'high', DT);
    heavyWorld.blobs.push(heavy);

    for (let i = 0; i < 18; i++) {
      step(lightWorld, DT);
      step(heavyWorld, DT);
    }

    const [lightVx] = velocity(light, DT);
    const [heavyVx] = velocity(heavy, DT);
    expect(lightBounces).toBe(1);
    expect(lightVx).toBeGreaterThan(260);
    expect(lightVx).toBeGreaterThan(heavyVx * 2);
  });

  it('predicts multi-wall bank trajectories and identifies mergeable target blobs', () => {
    const world = createWorld(makeTestBounds(400), {
      canMerge: () => true,
      onMerge: () => {},
    });
    const shooter = makeBlob(16, 80, 95, 'tray');
    const target = makeBlob(16, 175, 360, 'well');
    world.blobs.push(shooter, target);

    const path: number[] = [];
    const lowPred = predictLanding(world, shooter, -540, 420, true, 0, DT, path);
    expect(lowPred.bounces).toBe(0);
    expect(lowPred.landed).toBe(false);

    const bankPred = predictLanding(world, shooter, -540, 420, true, 1, DT, path);
    expect(bankPred.bounces).toBe(1);
    expect(bankPred.landed).toBe(true);
    expect(bankPred.bouncePoints.length).toBe(2);
    // 预览反弹点紧贴左井壁（wellL = 10）
    expect(bankPred.bouncePoints[0]).toBeLessThanOrEqual(world.bounds.wellL + 2);
  });

  it('seals jellies below WELL_TOP once inside the well so upward pressure never pops them into the tray', () => {
    const world = createWorld(makeTestBounds(420), {
      canMerge: () => true,
      onMerge: () => {},
    });
    const dropped = makeBlob(8, 200, 95, 'tray');
    launchIntoWell(dropped, 0, 620, 'mid', DT);
    world.blobs.push(dropped);

    for (let i = 0; i < 20; i++) step(world, DT);
    expect(dropped.enteredWell).toBe(true);

    // 模拟井内剧烈挤压向上猛推，绝不能越过井口 WELL_TOP 弹回托盘
    setVelocity(dropped, 0, -1100, DT);
    for (let i = 0; i < 24; i++) {
      step(world, DT);
      expect(topOf(dropped)).toBeGreaterThanOrEqual(WELL_TOP - 0.5);
    }
  });

  it('upgrades <= 256 targets when hit by a dew jelly and self-condenses when stranded', () => {
    let mergedValue = 0;
    let usedDew = false;
    const world = createWorld(makeTestBounds(420), {
      canMerge: () => true,
      onMerge: (merged, _from, meta) => {
        mergedValue = merged.value;
        usedDew = meta.dewUsed;
      },
      onDewCondense: (blob) => {
        condenseDewBlob(blob, DEW_CONDENSE_VALUE);
      },
    });

    const target = makeBlob(64, 200, 520, 'well');
    const dew = makeBlob(DEW_VALUE, 200, 455, 'tray');
    launchIntoWell(dew, 0, 320, 'mid', DT);
    world.blobs.push(target, dew);

    for (let i = 0; i < 45; i++) step(world, DT);
    expect(usedDew).toBe(true);
    expect(mergedValue).toBe(128);

    // 井里只有 512 时，落定的凝露水滴会在超时后自动凝结为 16，不留死块
    const soloDew = makeBlob(DEW_VALUE, 120, WELL_BOTTOM - 22, 'well');
    const huge = makeBlob(512, 310, WELL_BOTTOM - 78, 'well');
    world.blobs = [huge, soloDew];
    for (let i = 0; i < 280; i++) step(world, DT);
    expect(soloDew.value).toBe(DEW_CONDENSE_VALUE);
  });
});
