import { afterEach, expect, it, vi } from 'vitest';
import { createSound } from './sound';

const audio = vi.hoisted(() => ({
  download: vi.fn(async (_url: string): Promise<ArrayBuffer | null> => new ArrayBuffer(4)),
  dropOld: vi.fn(async () => {}),
}));
vi.mock('@/game/audio-cache', () => ({ createAudioCache: () => audio }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('prefetches only requested sectors, shares duplicates and retries a missing track', async () => {
  const sound = createSound();
  sound.preload();
  sound.preload();
  expect(audio.download).toHaveBeenCalledTimes(1);
  audio.download.mockResolvedValueOnce(null);
  sound.fetchScenes(['海滨晨光', '花田风车']);
  expect(audio.download).toHaveBeenCalledTimes(2);
  await vi.waitFor(() => {
    sound.fetchScenes(['海滨晨光']);
    expect(audio.download).toHaveBeenCalledTimes(3);
  });
  sound.fetchScenes(['花田风车', '水晶洞穴']);
  expect(audio.download).toHaveBeenCalledTimes(4);
  expect(audio.download.mock.calls[3][0]).toContain('sector3_snow');
});
it('honours mute and ignores requests after disposal', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'off', setItem: vi.fn() });
  vi.stubGlobal('window', { clearInterval: vi.fn() });
  const sound = createSound();
  sound.preload();
  sound.fetchScenes(['花田风车']);
  sound.setScene('海滨晨光');
  expect(audio.download).not.toHaveBeenCalled();
  sound.setMuted(false);
  expect(audio.download).toHaveBeenCalledTimes(2);
  sound.dispose();
  sound.fetchScenes(['水晶洞穴']);
  expect(audio.download).toHaveBeenCalledTimes(2);
});
