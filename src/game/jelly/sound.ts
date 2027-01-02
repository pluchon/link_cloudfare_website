// 果冻 2048 的多变体混合治愈系 Q 弹音效：
// 1. 主体采用 OSS 音频精灵（Case Portman Audio 真录温暖触感音效 + VCSL 原声卡林巴/马林巴/民谣竖琴/钢琴采样），
//    通过 createAudioCache 持久缓存在浏览器 Cache Storage，刷新无需重复下载；
// 2. 每个动作（拿起、弹射、借壁、融合、暴击、凝露）均配备 3～5 套不同音色变体，每次随机抽取且不与上一次连重，附带人性化微音高浮动；
// 3. 底层轻垫一层随果冻体积重量与蓄力档位联动的 Web Audio 软胶气泡低频共鸣（离线或首包未就绪时亦能无缝兜底）；
// 4. 连续融合判定窗口放宽至 2.85 秒，果冻自行滚动停顿 1～2 秒后触发的连锁依然延续五声音阶爽感攀升。

import { createAudioCache } from '../audio-cache';
import marks from './audio.json';
import type { ChargeTier } from './rules';

const OSS_DIR =
  'https://zlhimage.oss-cn-guangzhou.aliyuncs.com/personal_website_other/game/jelly-2048';
const SFX_URL = `${OSS_DIR}/sfx_${marks.stamp}.mp3?v=${marks.version}`;
const TAIL = 0.04;

// C 大调五声音阶连击阶梯（9 级，跨越一个半八度）与精灵中的 4 个真实乐器采样音区锚点 [C4, F4, A4, D5]
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19] as const;
const ANCHOR_SEMI = [0, 5, 9, 14] as const;
const BOUNCE_CHORD = [0, 4, 7, 12] as const;
const MERGE_FAMILIES = ['a', 'b', 'c', 'd'] as const;
// 允许果冻滚动 1～2 秒后再撞上相邻果冻时依然接续连击音阶
const COMBO_GAP = 2.85;

const PICK_CUES = ['pick0', 'pick1', 'pick2', 'pick3'] as const;
const LAUNCH_LOW_CUES = ['launch0', 'launch1', 'launch2'] as const;
const LAUNCH_HIGH_CUES = ['launch1', 'launch2', 'launch3', 'launch4'] as const;
const BOUNCE_CUES = ['bounce0', 'bounce1', 'bounce2', 'bounce3'] as const;
const CRIT_CUES = ['crit0', 'crit1', 'crit2'] as const;
const DEW_CUES = ['dew0', 'dew1', 'dew2'] as const;

type CueTable = Record<string, readonly [number, number]>;
const CUES = marks.sfx as unknown as CueTable;

export function createDing() {
  const cache = createAudioCache('jelly-audio-', marks.version);
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let sprite: AudioBuffer | null = null;
  let rawBytesPromise: Promise<ArrayBuffer | null> | null = null;
  let decodePromise: Promise<void> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let muted = false;
  let combo = 0;
  let lastMergeAt = -Infinity;

  // 各动作上一次抽中的变体下标，保证相邻两次触发一定换音色
  const lastVariant: Record<string, number> = {};

  function nextVariant(group: string, count: number): number {
    if (count <= 1) return 0;
    const prev = lastVariant[group] ?? -1;
    let pick = Math.floor(Math.random() * count);
    if (pick === prev) {
      pick = (pick + 1 + Math.floor(Math.random() * (count - 1))) % count;
    }
    lastVariant[group] = pick;
    return pick;
  }

  function jitter(spread = 0.018): number {
    return 1 + (Math.random() * 2 - 1) * spread;
  }

  function fetchRaw(): Promise<ArrayBuffer | null> {
    if (rawBytesPromise) return rawBytesPromise;
    void cache.dropOld();
    rawBytesPromise = cache.download(SFX_URL).then((buf) => {
      if (!buf) rawBytesPromise = null;
      return buf;
    });
    return rawBytesPromise;
  }

  function warmDecode(c: AudioContext) {
    if (sprite || decodePromise || disposed) return;
    decodePromise = fetchRaw()
      .then(async (bytes) => {
        if (!bytes || disposed || ctx !== c) return;
        // slice(0) 复制一份供 decodeAudioData 消费，避免失败重试时原缓冲被分离
        const decoded = await c.decodeAudioData(bytes.slice(0));
        if (!disposed && ctx === c) {
          sprite = decoded;
        }
      })
      .catch(() => {
        // 解码或网络异常时保留 Web Audio 兜底，下次交互允许重试
      })
      .finally(() => {
        decodePromise = null;
      });
  }

  function ensure(): AudioContext | null {
    if (disposed) return null;
    if (ctx) {
      if (!sprite && !muted) warmDecode(ctx);
      return ctx;
    }
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.48;
    master.connect(ctx.destination);
    if (!muted) warmDecode(ctx);
    return ctx;
  }

  // 进入果冻游戏页后空闲预取 ~180KB 精灵至内存/Cache Storage，首次触碰即可零延迟解码发声
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (!disposed && !muted) void fetchRaw();
  }, 120);

  // 播放精灵中的真实录音切片，尾端做平滑微淡出防止截断咔哒声
  function playCue(name: string, gain: number, rate: number, delay = 0): boolean {
    if (!ctx || !master || !sprite) return false;
    const cue = CUES[name];
    if (!cue) return false;
    const [offset, duration] = cue;
    const start = ctx.currentTime + Math.max(0, delay);
    const playDur = Math.max(0.03, duration + TAIL);
    const safeRate = Math.max(0.55, Math.min(1.85, rate));
    const wallDur = playDur / safeRate;

    const src = ctx.createBufferSource();
    const env = ctx.createGain();
    src.buffer = sprite;
    src.playbackRate.setValueAtTime(safeRate, start);

    const fadeOut = Math.min(0.028, wallDur * 0.35);
    env.gain.setValueAtTime(gain, start);
    env.gain.setValueAtTime(gain, start + Math.max(0.005, wallDur - fadeOut));
    env.gain.exponentialRampToValueAtTime(0.0001, start + wallDur);

    src.connect(env).connect(master);
    src.start(start, offset, playDur);
    return true;
  }

  // 软胶物理底层共鸣核：真实采样负责清脆瞬态与原声质感，此层补充与果冻体积联动的 Q 弹软肉呼吸感（兼作首包未到时的多音色兜底）
  function elasticBody(
    baseFreq: number,
    bendRatio: number,
    riseTime: number,
    gain: number,
    start: number,
    length: number,
    variant = 0,
  ) {
    if (!ctx || !master) return;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const env = ctx.createGain();

    const f0 = Math.max(45, baseFreq * (0.54 + (variant % 3) * 0.05));
    const fPeak = Math.max(65, baseFreq * bendRatio);
    const fEnd = Math.max(55, baseFreq);

    osc.type = variant % 2 === 0 ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(fPeak, start + riseTime);
    osc.frequency.exponentialRampToValueAtTime(fEnd, start + Math.min(length, riseTime * 2.2));

    filter.type = 'lowpass';
    filter.Q.value = variant % 2 === 0 ? 1.8 : 1.2;
    filter.frequency.setValueAtTime(Math.max(180, f0 * 2.1), start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(300, fPeak * 2.8), start + riseTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(200, fEnd * 1.9), start + length);

    env.gain.setValueAtTime(0.0001, start);
    env.gain.linearRampToValueAtTime(gain, start + Math.min(0.01, riseTime * 0.45));
    env.gain.exponentialRampToValueAtTime(0.0001, start + length);

    osc.connect(filter).connect(env).connect(master);
    osc.start(start);
    osc.stop(start + length + 0.02);
  }

  return {
    unlock() {
      const c = ensure();
      if (!c) return;
      if (c.state === 'suspended') void c.resume();
      if (!muted) warmDecode(c);
    },
    resetCombo() {
      combo = 0;
      lastMergeAt = -Infinity;
    },
    // 按住果冻：4 套真录水珠/软垫轻触声随机切换，大果冻音色更温厚
    pick(level = 1) {
      const c = ensure();
      if (!c || muted || c.state !== 'running') return;
      const idx = nextVariant('pick', PICK_CUES.length);
      const weight = Math.max(0.8, 1.06 - 0.03 * Math.max(0, level - 1));
      const rate = weight * jitter(0.022);
      const hit = playCue(PICK_CUES[idx], 0.34 * jitter(0.05), rate);
      elasticBody(310 * weight, 1.12, 0.024, hit ? 0.045 : 0.14, c.currentTime, 0.07, idx);
    },
    // 松手弹射：按低/中/高蓄力从 5 套真录 Q 弹啵咻声中随机抽取，配合底层橡皮回弹弯音
    launch(tier: ChargeTier, intoWell: boolean) {
      const c = ensure();
      if (!c || muted || c.state !== 'running') return;
      const pool = tier === 'low' ? LAUNCH_LOW_CUES : LAUNCH_HIGH_CUES;
      const idx = nextVariant('launch', pool.length);
      const tierRate = tier === 'high' ? 1.07 : tier === 'mid' ? 1.01 : 0.95;
      const amp = intoWell ? (tier === 'high' ? 0.56 : 0.44) : 0.34;
      const hit = playCue(pool[idx], amp * jitter(0.05), tierRate * jitter(0.02));
      const subBase = tier === 'high' ? 340 : tier === 'mid' ? 290 : 250;
      elasticBody(
        subBase,
        tier === 'high' ? 1.24 : 1.15,
        0.038,
        hit ? 0.075 : 0.24,
        c.currentTime,
        0.12,
        idx,
      );
    },
    // 撞壁反弹：4 套真录碰撞 + 原声敲击（卡林巴/马林巴/竖琴/钢琴）随机切换，随连弹次数沿大三和弦爬升
    bounce(bounces: number, level: number) {
      const c = ensure();
      if (!c || muted || c.state !== 'running') return;
      const idx = nextVariant('bounce', BOUNCE_CUES.length);
      const chordStep = BOUNCE_CHORD[Math.min(BOUNCE_CHORD.length - 1, Math.max(0, bounces - 1))];
      const weight = Math.max(0.78, 1.06 - 0.032 * Math.max(0, level - 1));
      const rate = 2 ** (chordStep / 12) * weight * jitter(0.016);
      const hit = playCue(BOUNCE_CUES[idx], 0.48 * jitter(0.05), rate);
      const subFreq = 330 * rate;
      elasticBody(subFreq, 1.16, 0.024, hit ? 0.065 : 0.26, c.currentTime, 0.1, idx);
    },
    // 合成升级：4 套 Q 弹真录+原声家族随机轮换，2.85s 宽容窗口内沿 C 大调五声音阶逐级攀升
    play(slow = 1, bounces = 0, dew = false) {
      const c = ensure();
      if (!c || muted || c.state !== 'running') return;
      const now = c.currentTime;
      combo = now - lastMergeAt <= COMBO_GAP ? Math.min(combo + 1, PENTATONIC.length - 1) : 0;
      lastMergeAt = now;

      const famIdx = nextVariant('mergeFam', MERGE_FAMILIES.length);
      const fam = MERGE_FAMILIES[famIdx];
      const targetSemi = PENTATONIC[combo];
      const anchorIdx = combo <= 1 ? 0 : combo <= 3 ? 1 : combo <= 5 ? 2 : 3;
      const deltaSemi = targetSemi - ANCHOR_SEMI[anchorIdx];
      const pitchSlow = 0.88 + 0.12 * slow;
      const rate = 2 ** (deltaSemi / 12) * pitchSlow * jitter(0.014);

      const hit = playCue(`merge_${fam}${anchorIdx}`, 0.72 * jitter(0.04), rate);
      const subFreq = 220 * 2 ** (targetSemi / 12) * pitchSlow;
      elasticBody(subFreq, 1.18, 0.04, hit ? 0.095 : 0.42, now, 0.18 / Math.max(0.6, slow), famIdx);

      // 借壁暴击合成或 3 连击以上：叠加随机祝贺清脆尾音
      if (bounces > 0 || combo >= 2) {
        const critIdx = nextVariant('crit', CRIT_CUES.length);
        const critRate = (bounces >= 2 ? 1.08 : 1.0) * jitter(0.018);
        playCue(CRIT_CUES[critIdx], bounces > 0 ? 0.46 : 0.34, critRate, 0.032);
      }
      // 凝露水滴催化升级：叠加随机晶莹水露铃音
      if (dew) {
        const dewIdx = nextVariant('dew', DEW_CUES.length);
        playCue(DEW_CUES[dewIdx], 0.52, jitter(0.02), 0.024);
      }
    },
    setMuted(value: boolean) {
      muted = value;
      if (!muted && ctx) warmDecode(ctx);
    },
    close() {
      disposed = true;
      if (idleTimer !== null) {
        clearTimeout(idleTimer);
        idleTimer = null;
      }
      sprite = null;
      void ctx?.close();
      ctx = null;
      master = null;
    },
  };
}
