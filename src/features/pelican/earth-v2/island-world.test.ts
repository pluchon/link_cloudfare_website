import { Group, Mesh, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPelicanGltfLoader } from '../assets';
import { createIslandTransfer } from './island-transfer';
import {
  COLLECTIBLE_RESPAWN_DELAY_SEC,
  COLLECTIBLE_RESPAWN_DIST_M,
  IslandWorld,
  shouldRespawnClosedLoopItem,
} from './island-world';
import { buildFigureEightFixture } from './spline-fixture';
import { SplineGraph } from './spline-graph';

describe('shouldRespawnClosedLoopItem (Lap 2+ progressive collectible respawn)', () => {
  it('never respawns on open expedition tracks (e.g., Island 2)', () => {
    expect(
      shouldRespawnClosedLoopItem(
        false,
        10,
        10 + COLLECTIBLE_RESPAWN_DELAY_SEC + 30,
        0,
        0,
        COLLECTIBLE_RESPAWN_DIST_M + 100,
        0,
      ),
    ).toBe(false);
  });

  it('never respawns uncollected items or items collected too recently', () => {
    expect(shouldRespawnClosedLoopItem(true, -1, 100, 0, 0, 300, 0)).toBe(false);
    expect(
      shouldRespawnClosedLoopItem(
        true,
        50,
        50 + COLLECTIBLE_RESPAWN_DELAY_SEC - 0.5,
        0,
        0,
        COLLECTIBLE_RESPAWN_DIST_M + 50,
        0,
      ),
    ).toBe(false);
  });

  it('waits until the rider is far enough away in XZ to avoid visible pop-in', () => {
    const readyTime = 10 + COLLECTIBLE_RESPAWN_DELAY_SEC + 5;
    expect(
      shouldRespawnClosedLoopItem(true, 10, readyTime, 0, 0, COLLECTIBLE_RESPAWN_DIST_M - 5, 0),
    ).toBe(false);
    expect(
      shouldRespawnClosedLoopItem(true, 10, readyTime, 0, 0, COLLECTIBLE_RESPAWN_DIST_M, 0),
    ).toBe(true);
  });

  it('handles items collected at simTime = 0 cleanly', () => {
    expect(
      shouldRespawnClosedLoopItem(
        true,
        0,
        COLLECTIBLE_RESPAWN_DELAY_SEC,
        10,
        -20,
        10 + COLLECTIBLE_RESPAWN_DIST_M,
        -20,
      ),
    ).toBe(true);
  });
});

vi.mock('../assets', async (original) => ({
  ...(await original<typeof import('../assets')>()),
  createPelicanGltfLoader: vi.fn(),
}));

it('releases a late GLB without installing terrain or starting another request', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const bundle = (
    await vi.importActual<typeof import('../assets')>('../assets')
  ).createPelicanGltfLoader();
  const dispose = vi.spyOn(bundle, 'dispose');
  const mesh = new Mesh();
  const late = new Group().add(mesh);
  const release = vi.spyOn(mesh.geometry, 'dispose');
  const load = vi
    .spyOn(bundle.loader, 'loadAsync')
    .mockRejectedValue(new Error('unexpected request'));
  load.mockResolvedValueOnce({ scene: late } as Awaited<
    ReturnType<typeof bundle.loader.loadAsync>
  >);
  vi.mocked(createPelicanGltfLoader).mockReturnValueOnce(bundle);
  try {
    const world = new IslandWorld(new Scene(), new SplineGraph(buildFigureEightFixture()));
    const progress = vi.fn();
    const loading = world.loadAssets(null, progress);
    world.dispose();
    await loading;
    expect(load).toHaveBeenCalledTimes(1);
    expect(progress).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
    expect(late.parent).toBeNull();
    expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
});

it.each([true, false])(
  'transfers ownership once at the bridge or releases a bad destination (valid: %s)',
  async (valid) => {
    const bundle = (
      await vi.importActual<typeof import('../assets')>('../assets')
    ).createPelicanGltfLoader();
    const mesh = new Mesh();
    const terrain = new Group().add(mesh);
    const dispose = vi.spyOn(mesh.geometry, 'dispose');
    vi.spyOn(bundle.loader, 'loadAsync').mockResolvedValueOnce({ scene: terrain } as Awaited<
      ReturnType<typeof bundle.loader.loadAsync>
    >);
    vi.mocked(createPelicanGltfLoader).mockReturnValueOnce(bundle);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(Response.json(valid ? buildFigureEightFixture() : {}))
        .mockResolvedValueOnce(new Response(null, { status: 404 })),
    );
    try {
      const transfer = createIslandTransfer(new Scene());
      await transfer.prepare();
      expect(transfer.takeAtBridge('main', 450)).toBeNull();
      expect(transfer.takeAtBridge('sea_bridge_spur', 439)).toBeNull();
      const destination = transfer.takeAtBridge('sea_bridge_spur', 440);
      if (valid) expect(destination?.terrain).toBe(terrain);
      else expect(destination).toBeNull();
      expect(transfer.takeAtBridge('sea_bridge_spur', 450)).toBeNull();
      transfer.dispose();
      expect(dispose).toHaveBeenCalledTimes(valid ? 0 : 1);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  },
);
