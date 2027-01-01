import type { PickupEvents } from '../earth-v2/island-world';
import type { ZoneSlug } from '../earth-v2/spline-schema';

const COMBO_WINDOW_SEC = 2.8;

export class RideScore {
  fishCount = 0;
  ringCount = 0;
  score = 0;
  readonly collectedTokens = new Set<ZoneSlug>();
  comboCount = 0;
  comboTimer = 0;
  comboPoints = 0;
  comboPunch = 0;

  reset() {
    this.fishCount = 0;
    this.ringCount = 0;
    this.score = 0;
    this.collectedTokens.clear();
    this.comboCount = 0;
    this.comboTimer = 0;
    this.comboPoints = 0;
    this.comboPunch = 0;
  }
  tick(dt: number, playing: boolean) {
    if (playing && this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer <= 0) {
        this.comboCount = 0;
        this.comboPoints = 0;
      }
    }
    this.comboPunch = Math.max(0, this.comboPunch - dt * 3.2);
  }

  collect(picked: PickupEvents) {
    this.fishCount += picked.fish + picked.goldFish;
    this.score += picked.fish * 10 + picked.goldFish * 50;
    if (picked.bolts > 0) this.score += 30;
    if (picked.chilis > 0) this.score += 50;
    if (picked.rockets > 0) this.score += 60;
    if (picked.magnets > 0) this.score += 40;
    if (picked.rings > 0) {
      this.ringCount += picked.rings;
      this.comboCount = this.comboTimer > 0 ? this.comboCount + picked.rings : picked.rings;
      this.comboTimer = COMBO_WINDOW_SEC;
      const ringAward = 40 * this.comboCount;
      this.comboPoints = this.comboCount === 1 ? ringAward : this.comboPoints + ringAward;
      this.score += ringAward;
      if (this.comboCount >= 2) {
        this.comboPunch = 1;
      } else {
        this.comboPunch = Math.max(this.comboPunch, 0.55);
      }
    }
  }

  collectToken(slug: ZoneSlug) {
    if (this.collectedTokens.has(slug)) return false;
    this.collectedTokens.add(slug);
    this.score += 120;
    return true;
  }
}
