import { describe, it, expect } from 'vitest';
import {
  CLASSES, DEFAULT_QUIZ, accuracy, answerQuestion, createQuiz, levelFor,
  makeQuestion, makeRng,
  type SpectralType,
} from '../src/features/stellar-quiz/sim';

describe('恒星光谱速配核心', () => {
  it('七型按温度从高到低排列且区间连续', () => {
    expect(CLASSES.map((c) => c.type).join('')).toBe('OBAFGKM');
    for (let i = 0; i < CLASSES.length; i++) {
      expect(CLASSES[i].tempMin).toBeLessThan(CLASSES[i].tempMax);
      if (i > 0) expect(CLASSES[i].tempMax).toBe(CLASSES[i - 1].tempMin);
    }
  });

  it('出题确定性：同 rng 序列产出同题', () => {
    const a = makeRng(999), b = makeRng(999);
    expect(makeQuestion(a, 0)).toEqual(makeQuestion(b, 0));
  });

  it('题目温度落在答案类型的区间内', () => {
    const rng = makeRng(2026);
    for (let i = 0; i < 200; i++) {
      const q = makeQuestion(rng, i % 4);
      const cls = CLASSES.find((c) => c.type === q.answer)!;
      expect(q.tempK).toBeGreaterThanOrEqual(cls.tempMin);
      expect(q.tempK).toBeLessThan(cls.tempMax);
      expect(q.color).toBe(cls.color);
      expect(q.hint).toBe(cls.hint);
    }
  });

  it('难度随连击提升', () => {
    expect(levelFor(0)).toBe(0);
    expect(levelFor(3)).toBe(1);
    expect(levelFor(6)).toBe(2);
    expect(levelFor(10)).toBe(3);
    expect(levelFor(999)).toBe(DEFAULT_QUIZ.levels.length - 1);
  });

  it('答对累加连击与得分，含难度加成', () => {
    const s = createQuiz();
    const q: ReturnType<typeof makeQuestion> = {
      tempK: 5800, color: '#fff4ea', hint: '测试', answer: 'G', level: 2,
    };
    const r = answerQuestion(s, q, 'G');
    // 100 + 连击1×20 + 难度2×25 = 170
    expect(r.score).toBe(170);
    expect(r.combo).toBe(1);
    expect(r.correct).toBe(1);
    expect(r.total).toBe(1);
  });

  it('答错连击归零、不加分，但保留最高连击', () => {
    const s = { ...createQuiz(), combo: 5, bestCombo: 5, score: 800 };
    const q = { tempK: 30000, color: '#9bb0ff', hint: 't', answer: 'O' as SpectralType, level: 0 };
    const r = answerQuestion(s, q, 'M');
    expect(r.score).toBe(800);
    expect(r.combo).toBe(0);
    expect(r.bestCombo).toBe(5);
    expect(r.correct).toBe(0);
  });

  it('正确率计算含零总题保护', () => {
    expect(accuracy(createQuiz())).toBe(0);
    const s = { ...createQuiz(), correct: 3, total: 4 };
    expect(accuracy(s)).toBe(0.75);
  });

  it('七型颜色与线索均非空', () => {
    for (const c of CLASSES) {
      expect(c.color).toMatch(/^#/);
      expect(c.hint.length).toBeGreaterThan(0);
    }
  });
});
