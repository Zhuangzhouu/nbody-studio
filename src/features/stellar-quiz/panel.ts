/**
 * 恒星光谱速配 UI：限时答题，颜色块 + 温度 + 特征线索，OBAFGKM 七按钮。
 * 连击/得分/正确率结算，最高分持久化。独立命名空间 sq-*。
 */

import { el } from '../../ui/widgets';
import {
  CLASSES, DEFAULT_QUIZ, accuracy, answerQuestion, createQuiz, levelFor,
  makeQuestion, makeRng,
  type Question, type QuizState, type SpectralType,
} from './sim';

const BEST_KEY = 'nbody.stellar-quiz.best';

function loadBest(): number {
  try {
    const n = Number(localStorage.getItem(BEST_KEY));
    return Number.isFinite(n) ? n : 0;
  } catch { return 0; }
}

export class StellarQuizPanel {
  readonly root: HTMLElement;
  private starEl!: HTMLElement;
  private tempEl!: HTMLElement;
  private hintEl!: HTMLElement;
  private hud!: HTMLElement;
  private timerEl!: HTMLElement;
  private timerFill!: HTMLElement;
  private feedback!: HTMLElement;
  private bestEl!: HTMLElement;
  private state: QuizState = createQuiz();
  private q: Question | null = null;
  private rng = makeRng(20261210);
  private best = loadBest();
  private timeLeft = DEFAULT_QUIZ.duration;
  private running = false;
  private frame = 0;
  private lastTs = 0;
  private locked = false;

  constructor(parent: HTMLElement) {
    this.root = el('div', 'sq-panel');
    this.root.id = 'stellar-quiz-panel';
    parent.append(this.root);
    this.render();
    this.showIdle();
    this.updateBest();
  }

  focus(): void { this.root.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  dispose(): void { this.running = false; cancelAnimationFrame(this.frame); }

  private render(): void {
    this.root.append(el('div', 'sq-head', '🌈 恒星光谱速配 · 60 秒内看温度与颜色选出光谱型'));

    const stage = el('div', 'sq-stage');
    stage.id = 'sq-stage';
    this.starEl = el('div', 'sq-star'); this.starEl.id = 'sq-star';
    this.tempEl = el('div', 'sq-temp'); this.tempEl.id = 'sq-temp';
    this.hintEl = el('div', 'sq-hint'); this.hintEl.id = 'sq-hint';
    stage.append(this.starEl, this.tempEl, this.hintEl);
    this.root.append(stage);

    const timerBar = el('div', 'sq-timerbar');
    this.timerFill = el('div', 'sq-timerfill'); this.timerFill.id = 'sq-timerfill';
    timerBar.append(this.timerFill);
    this.timerEl = el('div', 'sq-timer'); this.timerEl.id = 'sq-timer';
    this.root.append(timerBar, this.timerEl);

    const choices = el('div', 'sq-choices'); choices.id = 'sq-choices';
    for (const cls of CLASSES) {
      const btn = el('button', 'sq-choice', cls.type) as HTMLButtonElement;
      btn.type = 'button';
      btn.dataset.sqType = cls.type;
      btn.style.setProperty('--sq-color', cls.color);
      btn.addEventListener('click', () => this.choose(cls.type));
      choices.append(btn);
    }
    this.root.append(choices);

    this.feedback = el('div', 'sq-feedback'); this.feedback.id = 'sq-feedback';
    this.hud = el('div', 'sq-hud'); this.hud.id = 'sq-hud';
    this.bestEl = el('div', 'sq-best'); this.bestEl.id = 'sq-best';
    this.root.append(this.feedback, this.hud, this.bestEl);

    const actions = el('div', 'chips sq-actions');
    const startBtn = el('button', 'btn btn--apply', '▶ 开始挑战') as HTMLButtonElement;
    startBtn.type = 'button'; startBtn.id = 'sq-start';
    startBtn.addEventListener('click', () => this.start());
    actions.append(startBtn);
    this.root.append(actions);
  }

  private showIdle(): void {
    this.starEl.style.background = '#334155';
    this.starEl.style.boxShadow = 'none';
    this.tempEl.textContent = '点击「开始挑战」开始计时';
    this.hintEl.textContent = 'O 热蓝 → M 冷红：OBAFGKM';
    this.timerEl.textContent = `剩余 ${DEFAULT_QUIZ.duration}s`;
    this.timerFill.style.width = '100%';
    this.hud.textContent = '得分 0 · 连击 0 · 正确率 0%';
    this.feedback.textContent = '';
    this.feedback.dataset.result = '';
  }

  private start(): void {
    this.state = createQuiz();
    this.state.status = 'playing';
    this.timeLeft = DEFAULT_QUIZ.duration;
    this.rng = makeRng(Date.now() & 0xffffffff);
    this.running = true;
    this.lastTs = 0;
    this.nextQuestion();
    cancelAnimationFrame(this.frame);
    this.loop();
  }

  private nextQuestion(): void {
    const level = levelFor(this.state.combo);
    this.q = makeQuestion(this.rng, level);
    this.locked = false;
    this.starEl.style.background = this.q.color;
    this.starEl.style.boxShadow = `0 0 46px 12px ${this.q.color}66`;
    this.tempEl.textContent = `表面温度 ≈ ${this.q.tempK.toLocaleString()} K`;
    this.hintEl.textContent = `线索：${this.q.hint}`;
    this.feedback.textContent = '';
    this.feedback.dataset.result = '';
    this.updateHud();
  }

  private choose(type: SpectralType): void {
    if (this.state.status !== 'playing' || this.locked || !this.q) return;
    this.locked = true;
    const correct = type === this.q.answer;
    this.state = answerQuestion(this.state, this.q, type);
    this.feedback.textContent = correct
      ? `✅ 正确！这是 ${this.q.answer} 型 · ${this.q.hint}`
      : `❌ 答错了，正确答案是 ${this.q.answer} 型（${this.q.hint}）`;
    this.feedback.dataset.result = correct ? 'ok' : 'bad';
    this.updateHud();
    if (this.state.score > this.best) {
      this.best = this.state.score;
      try { localStorage.setItem(BEST_KEY, String(this.best)); } catch { /* 忽略 */ }
      this.updateBest();
    }
    window.setTimeout(() => {
      if (this.state.status === 'playing' && this.running) this.nextQuestion();
    }, 650);
  }

  private updateHud(): void {
    const acc = (accuracy(this.state) * 100).toFixed(0);
    this.hud.textContent =
      `得分 ${this.state.score} · 连击 ${this.state.combo}（最高 ${this.state.bestCombo}） · `
      + `正确 ${this.state.correct}/${this.state.total}（${acc}%）`;
  }

  private updateBest(): void {
    this.bestEl.textContent = this.best > 0 ? `最高分：${this.best}` : '最高分：暂无，开始挑战即记录';
  }

  private loop(): void {
    const tick = (ts: number) => {
      if (!this.running) return;
      const dt = this.lastTs ? Math.min(0.1, (ts - this.lastTs) / 1000) : 0;
      this.lastTs = ts;
      if (this.state.status === 'playing') {
        this.timeLeft = Math.max(0, this.timeLeft - dt);
        const ratio = this.timeLeft / DEFAULT_QUIZ.duration;
        this.timerFill.style.width = `${ratio * 100}%`;
        this.timerFill.style.background = ratio < 0.2 ? '#f87171' : '#5eead4';
        this.timerEl.textContent = `剩余 ${this.timeLeft.toFixed(1)}s`;
        if (this.timeLeft <= 0) this.finish();
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }

  private finish(): void {
    this.state = { ...this.state, status: 'over' };
    this.running = false;
    this.starEl.style.background = '#334155';
    this.starEl.style.boxShadow = 'none';
    this.tempEl.textContent = '⏰ 时间到！';
    this.hintEl.textContent =
      `最终得分 ${this.state.score} · 正确率 ${(accuracy(this.state) * 100).toFixed(0)}% · 最高连击 ${this.state.bestCombo}`;
    this.timerEl.textContent = '挑战结束 · 点击「开始挑战」再来一局';
  }
}
