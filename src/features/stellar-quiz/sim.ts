/**
 * 恒星光谱速配核心：给出表面温度/颜色/特征线索，玩家从 OBAFGKM 七型中选。
 * 确定性出题（seeded），限时连击计分。纯逻辑，零 DOM 依赖。
 */

export type SpectralType = 'O' | 'B' | 'A' | 'F' | 'G' | 'K' | 'M';

export interface StarClass {
  type: SpectralType;
  tempMin: number;   // 表面温度下限 K（含）
  tempMax: number;   // 上限 K（不含）
  color: string;     // 代表色
  hint: string;      // 特征线索
}

/** 经典 OBAFGKM 温度序列（近似值，教学用途）。 */
export const CLASSES: readonly StarClass[] = [
  { type: 'O', tempMin: 30000, tempMax: 60000, color: '#9bb0ff', hint: '蓝色，电离氦谱线，质量与光度极高' },
  { type: 'B', tempMin: 10000, tempMax: 30000, color: '#aabfff', hint: '蓝白色，中性氦谱线，如参宿七' },
  { type: 'A', tempMin: 7500, tempMax: 10000, color: '#cad7ff', hint: '白色，氢Balmer线最强，如天狼星' },
  { type: 'F', tempMin: 6000, tempMax: 7500, color: '#f8f7ff', hint: '黄白色，金属线渐强' },
  { type: 'G', tempMin: 5200, tempMax: 6000, color: '#fff4ea', hint: '黄色，太阳同类，钙 H/K 线明显' },
  { type: 'K', tempMin: 3700, tempMax: 5200, color: '#ffd2a1', hint: '橙色，金属线主导，如大角星' },
  { type: 'M', tempMin: 2400, tempMax: 3700, color: '#ffcc6f', hint: '红色，分子带（TiO），如参宿四' },
];

export interface Question {
  tempK: number;
  color: string;
  hint: string;
  answer: SpectralType;
  level: number;
}

export interface QuizState {
  score: number;
  combo: number;
  bestCombo: number;
  correct: number;
  total: number;
  status: 'ready' | 'playing' | 'over';
}

export interface QuizConfig {
  duration: number;       // 总时长（秒）
  levels: readonly number[]; // 各难度答对所需连击阈值
}

export const DEFAULT_QUIZ: QuizConfig = {
  duration: 60,
  levels: [0, 3, 6, 10],
};

export function makeRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 按连击数换算难度等级（0 起）。 */
export function levelFor(combo: number, cfg: QuizConfig = DEFAULT_QUIZ): number {
  let lv = 0;
  for (let i = 0; i < cfg.levels.length; i++) if (combo >= cfg.levels[i]) lv = i;
  return lv;
}

/**
 * 生成一题。level 越高，温度越靠近区间中部（更难），
 * 且线索从"颜色+特征"逐步省略为仅温度。
 */
export function makeQuestion(rng: () => number, level: number): Question {
  const cls = CLASSES[Math.floor(rng() * CLASSES.length)];
  const span = cls.tempMax - cls.tempMin;
  const u = rng();
  // level 越高，u 越集中在 0.5 附近（不靠端点猜）；低 level 取端点附近易判
  const centerBias = Math.min(0.85, level * 0.28);
  const biased = u * (1 - centerBias) + 0.5 * centerBias;
  const tempK = Math.round(cls.tempMin + biased * span);
  return {
    tempK,
    color: cls.color,
    hint: cls.hint,
    answer: cls.type,
    level,
  };
}

/** 计分：答对 +（100 + 连击×20 + 难度×25），答错连击归零。 */
export function answerQuestion(
  s: QuizState,
  q: Question,
  choice: SpectralType,
): QuizState {
  const correct = choice === q.answer;
  const combo = correct ? s.combo + 1 : 0;
  const bestCombo = Math.max(s.bestCombo, combo);
  const gained = correct ? 100 + combo * 20 + q.level * 25 : 0;
  return {
    ...s,
    score: s.score + gained,
    combo, bestCombo,
    correct: s.correct + (correct ? 1 : 0),
    total: s.total + 1,
  };
}

export function createQuiz(): QuizState {
  return { score: 0, combo: 0, bestCombo: 0, correct: 0, total: 0, status: 'ready' };
}

export function accuracy(s: QuizState): number {
  return s.total === 0 ? 0 : s.correct / s.total;
}
