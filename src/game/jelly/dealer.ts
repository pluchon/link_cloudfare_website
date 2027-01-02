// 出块发牌器：结合 Threes! 洗牌袋与进度阶梯演进。
// - 开局（最大块 < 64）：只发 2、4、8，节奏清爽；
// - 中盘（64 <= 最大块 < 256）：混入低概率 16，制造阶层阻隔并加快节奏；
// - 后盘（最大块 >= 256）：再混入小概率 32，同时始终保留足量 2、4 以便解救井底小数字。
// 支持快照与恢复，避免刷新页面重置牌堆。

const EARLY_DECK = [2, 2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8];
const MID_DECK = [2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8, 8, 16, 16];
const LATE_DECK = [2, 2, 2, 2, 2, 4, 4, 4, 4, 8, 8, 8, 16, 16, 16, 32];
const SIDE_BAG = [-1, -1, 1, 1];

export interface DealerSave {
  deck: number[];
  sides: number[];
  stage: number;
}

function stageFor(maxTile: number): number {
  if (maxTile >= 256) return 2;
  if (maxTile >= 64) return 1;
  return 0;
}

function sourceDeck(stage: number): number[] {
  if (stage >= 2) return LATE_DECK;
  if (stage === 1) return MID_DECK;
  return EARLY_DECK;
}

function shuffle(list: readonly number[]): number[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function drawFrom(bag: number[], source: readonly number[]): number {
  if (!bag.length) bag.push(...shuffle(source));
  const value = bag.pop();
  if (value === undefined) throw new Error('Cannot draw from an empty bag');
  return value;
}

export function createDealer(initial?: DealerSave) {
  let stage = initial?.stage ?? 0;
  const deck: number[] = initial?.deck ? initial.deck.slice() : [];
  const sides: number[] = initial?.sides ? initial.sides.slice() : [];

  return {
    value(maxTile = 2): number {
      const nextStage = stageFor(maxTile);
      if (nextStage > stage) {
        stage = nextStage;
        deck.length = 0;
      }
      return drawFrom(deck, sourceDeck(stage));
    },
    side(): number {
      return drawFrom(sides, SIDE_BAG);
    },
    snapshot(): DealerSave {
      return { deck: deck.slice(), sides: sides.slice(), stage };
    },
  };
}
