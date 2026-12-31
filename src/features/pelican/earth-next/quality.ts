// Quality is local to one mounted flight. A good window clears the streak,
// never the selected tier. Keep long tasks in the sample, exclude hidden tabs.
export const tiers = [
  { scale: 1, flowers: 85, shadow: 116, map: 2048, tree: 80, shrub: 50 },
  { scale: 0.82, flowers: 85, shadow: 116, map: 2048, tree: 80, shrub: 50 },
  { scale: 0.82, flowers: 63, shadow: 87, map: 2048, tree: 80, shrub: 50 },
  { scale: 0.82, flowers: 63, shadow: 87, map: 1024, tree: 57, shrub: 34 },
] as const;
export type Quality = (typeof tiers)[number];

export function qualityController() {
  let level = 0;
  let elapsed = 0;
  let frames = 0;
  let over = 0;
  let last = -1;
  function pause() {
    last = -1;
    elapsed = frames = over = 0;
  }
  return {
    get current() {
      return tiers[level];
    },
    get level() {
      return level;
    },
    pause,
    sample(now: number) {
      if (level === tiers.length - 1) return false;
      const dt = now - last;
      const first = last < 0;
      last = now;
      if (first || dt <= 0) return false;
      elapsed += dt;
      frames++;
      if (elapsed < 1500) return false;
      over = elapsed / frames > 20 ? over + 1 : 0;
      frames = elapsed = 0;
      if (over < 3) return false;
      level++;
      pause();
      return true;
    },
  };
}
