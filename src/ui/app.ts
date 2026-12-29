/**
 * 应用编排层：连接渲染器 / 物理 Worker / 控制面板 / HUD / 相机。
 * 主线程只做两件事：按倍速请求步进、把最新快照画出来。
 * 额外负责 JSON 配置的导入导出与 3D 相机交互。
 */

import {
  bodiesFromSet,
  configFromParams,
  configToJSON,
  downloadBlob,
  gunzip,
  gzip,
  parseConfigText,
} from '../core/config/serialize';
import { parseCheckpoint } from '../core/checkpoint';
import type { CheckpointBody } from '../core/checkpoint';
import { parseConfigFile } from '../core/config/stream';
import { validateConfig, type ValidationResult } from '../core/config/validate';
import { hashObject } from '../workspace/hash';
import { startEmbedMode, type EmbedAppBridge } from '../embed/bootstrap';
import { parseEmbedParams } from '../gallery/validate';
import type { BodyConfig, Diagnostics, SimulationConfig, Snapshot } from '../core/types';
import { Camera } from '../render/camera';
import { Renderer } from '../render/renderer';
import { ControlPanel } from './controls';
import { HelpOverlay } from './help';
import { Hud } from './hud';
import { ShortcutManager, type ShortcutDefinition } from './shortcuts';
import { PhysicsClient } from '../worker/client';
import {
  CanvasInteractions,
  ConfigHistory,
  type EnhancedHost,
  makeShareUrl,
  readShareHash,
  ReplayBuffer,
  Recorder,
  TouchGestures,
  type Selection,
} from './app-enhanced';
import { presetById, singleStarConfig } from '../core/presets';
import { preferredVideoFormat } from '../core/video-format';
import { SPECIAL_STARS } from '../core/special-stars';
import { setColorOverride, clearAllColorOverrides } from '../render/palette';
import { DEFAULT_PHYSICS } from '../core/params';
import { FieldOverlay } from './field-overlay';
import { guardConfigText, guardImportFile, RateLimiter, WorkerWatchdog } from './guard';
import { CollabClient, defaultRelayUrl, type Member } from '../net/collab';
import { CollabPanel } from './collab-panel';
import { AuthClient } from '../net/auth';
import { LoginPanel } from './login-panel';
import { applyStaticHostNotice } from './static-notice';
import { el } from './widgets';
import { SoundEngine } from '../core/audio';
import { Tutorial } from './tutorial';
import { WelcomeOverlay, type WelcomeMode } from './welcome';
import { attachStageButton } from '../features/game-stage/stage';
import { setSceneOwner } from '../core/scene-library';
import { togglePresentation } from './presentation';
import { ModuleLauncher, ALL_LAUNCH_MODULES, EXTRA_LAUNCH_MODULES, LAUNCH_MODULES, savedModule, type LaunchModule } from './module-launcher';
// 原创趣味功能：统一开关与惰性加载
import { FEATURES } from '../features/flags';
const LAUNCH_MODULE_BY_ID = new Map(LAUNCH_MODULES.map((m) => [m.id, m]));
import { BodyLabels } from './body-labels';

class App {
  private renderer: Renderer;
  private bodyLabels: BodyLabels | null = null;
  private camera = new Camera();
  private client: PhysicsClient;
  private panel: ControlPanel;
  private hud = new Hud();
  private shortcuts = new ShortcutManager();
  private help!: HelpOverlay;

  private snapshot: Snapshot | null = null;
  private diagnostics: Diagnostics | null = null;
  private playing = true;
  private stepAccumulator = 0;
  private speed = 1;
  private lastTime = performance.now();
  private bootDone = false;
  private bodiesOverride: BodyConfig[] | null = null;
  private lastConfig: SimulationConfig | null = null;
  private pendingBodiesExport: ((bodies: BodyConfig[]) => void) | null = null;
  /** fun(500)：等待 Worker 返回检查点。 */
  private pendingCheckpointExport: ((cp: unknown) => void) | null = null;
  private loadIntoEditor = false;
  private pendingBodiesLoad = false;
  private interactions!: CanvasInteractions;
  private history = new ConfigHistory();
  private recorder!: Recorder;
  private selection: Selection = null;
  private replayFrames: Array<{ vertex: Float32Array; count: number; step: number }> = [];
  private replayIndex = -1;
  private replayActive = false;
  private fieldOverlay!: FieldOverlay;
  private rebuildLimiter = new RateLimiter();
  private workerWatchdog: WorkerWatchdog | null = null;
  private collab: CollabClient | null = null;
  private collabPanel!: CollabPanel;
  private applyingRemote = false;
  private selfId = -1;
  private lastCameraPublish = 0;
  /** 当前假想星 id；渲染时按相位覆盖颜色，切回真实星时清空。 */
  private activeSpecialStarId: string | null = null;
  private auth = new AuthClient();
  private loginPanel!: LoginPanel;
  private devBadge!: HTMLElement;
  private sound = new SoundEngine();
  private tutorial!: Tutorial;
  private welcome!: WelcomeOverlay;
  private welcomeMode: WelcomeMode = 'guest';
  private moduleLauncher!: ModuleLauncher;
  private slingshotPanel: import('../features/slingshot/panel').SlingshotPanel | null = null;
  private scaleRulerPanel: import('../features/scale-ruler/panel').ScaleRulerPanel | null = null;
  private constellationPanel: import('../features/constellation/panel').ConstellationPanel | null = null;
  private blackholePanel: import('../features/blackhole/panel').BlackHolePanel | null = null;
  private keplerPanel: import('../features/kepler/panel').KeplerLabPanel | null = null;
  private lagrangePanel: import('../features/lagrange/panel').LagrangePanel | null = null;
  private lensingPanel: import('../features/lensing/panel').LensingPanel | null = null;
  private uxPolishPanel: import('../features/ux-polish/panel').UxPolishPanel | null = null;
  private lunarLanderPanel: import('../features/lunar-lander/panel').LunarLanderPanel | null = null;
  private meteorDefensePanel: import('../features/meteor-defense/panel').MeteorDefensePanel | null = null;
  private stellarQuizPanel: import('../features/stellar-quiz/panel').StellarQuizPanel | null = null;
  private warpRunnerPanel: import('../features/warp-runner/panel').WarpRunnerPanel | null = null;
  private dockingPanel: import('../features/docking/panel').DockingPanel | null = null;
  private rogueVoyagePanel: import('../features/rogue-voyage/panel').RogueVoyagePanel | null = null;
  private gameHubPanel: import('../features/game-hub/panel').GameHubPanel | null = null;
  /** 平台级模块（惰性加载）：科研工作区 / 批量实验 / 分析工作室 / 协作 2.0 / 画廊 / 插件 / 工作台。 */
  private workspacePanel: import('./workspace-panel').WorkspacePanel | null = null;
  private batchPanel: import('./batch-panel').BatchPanel | null = null;
  private analyticsPanel: import('./analytics-panel').AnalyticsPanel | null = null;
  private collab2Panel: import('./collab2-panel').Collab2Panel | null = null;
  private galleryPanel: import('./gallery-panel').GalleryPanel | null = null;
  private pluginsPanel: import('./plugins-panel').PluginsPanel | null = null;
  private workbenchPanel: import('./workbench-panel').WorkbenchPanel | null = null;
  private embedHost: import('../embed/host').EmbedHost | null = null;
  private onEmbedProgress: ((time: number) => void) | null = null;
  private lastMerged = 0;

  private playBtn = document.getElementById('btn-play') as HTMLButtonElement;
  private stepBtn = document.getElementById('btn-step') as HTMLButtonElement;
  private resetBtn = document.getElementById('btn-reset') as HTMLButtonElement;
  private speedInput = document.getElementById('speed') as HTMLInputElement;
  private speedLabel = document.getElementById('speed-value') as HTMLElement;
  private playLabel = document.getElementById('lbl-play') as HTMLElement;
  private playIcon = document.getElementById('ico-play') as HTMLElement;
  private panelBody = document.getElementById('panel-body') as HTMLElement;
  private boot = document.getElementById('boot') as HTMLElement;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.client = new PhysicsClient();
    this.client.onPluginForceStatus = (status) => {
      this.toast(`[插件内核] ${status.message}`, status.active ? 'info' : 'warn');
    };

    // 音效：首次用户手势解锁 AudioContext；按钮类元素点按给轻提示音
    const unlockAudio = () => this.sound.unlock();
    document.addEventListener('pointerdown', unlockAudio, { once: true });
    document.addEventListener('click', (e) => {
      const t = e.target as HTMLElement;
      if (t.closest('button, .chip, .badge--help')) this.sound.play('click');
    });

    this.panel = new ControlPanel(this.panelBody, {
      onApply: () => this.apply(),
      onPhysicsChange: (physics) => {
        this.camera.dimensions = physics.dimensions;
        this.client.setPhysics(physics);
      },
      onViewChange: (view) => this.client.setView(view),
      // 用户改动初始条件/数量即离开「显式逐体配置」模式
      onInitChange: () => { this.bodiesOverride = null; },
      onConfigText: (text) => this.importText(text),
      onConfigFile: (file) => void this.importFile(file),
      onExport: (mode) => this.exportConfig(mode),
      onExportCheckpoint: () => this.exportCheckpoint(),
      onCheckpointText: (text) => this.importCheckpoint(text),
      onBodiesChange: (bodies) => {
        this.bodiesOverride = bodies.length ? bodies : null;
      },
      onBodiesApply: (bodies) => {
        this.bodiesOverride = bodies;
        this.lastConfig = null;
        void this.rebuild(true);
      },
      onPreset: (id) => this.applyPreset(id),
      onSingleStar: (mass, z, spectralType) => this.applySingleStar(mass, z, spectralType),
      onSpecialStar: (id, proxyMass) => {
        const s = SPECIAL_STARS.find((x) => x.id === id);
        if (!s) return;
        this.activeSpecialStarId = s.id;
        // 切换假想星：先恢复所有默认色，避免上一颗星的相位色残留
        clearAllColorOverrides();
        // 用代理质量进入 auto 演化状态机，让假想星真正跑起来
        const cfg = singleStarConfig(proxyMass, undefined);
        cfg.stellar = { ...cfg.stellar!, metallicity: 0.014 };
        this.applyExternalConfig(cfg, `假想星 ${s.name}（代理 ${proxyMass} M☉）`);
        // 同样强制恒星光谱配色，让代理质量的演化颜色/大小可见
        this.panel.state.view.colorMode = 'stellar';
        this.panel.syncColorMode();
        this.client.setView(this.panel.state.view);
        this.toast(`${s.name}：${s.subtitle} · ${s.phases.length} 相位 · ${s.totalMyr.toExponential(1)} Myr（代理质量 ${proxyMass} M☉ 演化）`, 'ok');
      },
      onOrbitHelper: (radius, plane) => {
        const bodies = this.bodiesOverride ?? this.lastConfig?.bodies ?? [];
        if (!bodies.length) { this.panel.setEditorStatus('请先载入至少一个中心天体。', 'warn'); return; }
        this.panel.setEditorStatus(`环绕助手：请在逐条编辑器中选择中心体，半径 ${radius}，平面 ${plane}。`, 'info');
      },
      onRemoveDrift: (center) => {
        if (!this.client.removeDrift(center)) this.toast('物理内核忙碌，请稍后重试。', 'warn');
        else this.toast('已移除质心漂移');
      },
      onExportTrail: () => this.exportTrailCsv(),
      onShareLink: () => void this.shareLink(),
      onRecord: () => this.recorder.toggle((m) => this.toast(m)),
      onExportPng: () => this.exportPng(),
      onLabels: (enabled, showMass) => {
        if (this.bodyLabels) {
          this.bodyLabels.options.enabled = enabled;
          this.bodyLabels.options.showMass = showMass;
        }
      },
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onReplay: (dir) => this.replay(dir),
      onFewBodyApply: (config, label) => this.applyExternalConfig(config, label),
      onFewBodyCurrent: () => this.currentConfig(),
      onToggleField: () => {
        const on = this.fieldOverlay.toggle();
        this.toast(`势场热力图：${on ? '开' : '关'}`);
        if (on) this.client.requestField();
      },
      onBodiesLoad: () => {
        this.loadIntoEditor = true;
        if (!this.client.requestBodies()) {
          // Worker 正在计算：排队，等下一帧空闲时补发，不让用户点击落空
          this.pendingBodiesLoad = true;
          this.panel.setEditorStatus('已排队，等待物理内核空闲后载入…', 'warn');
        }
      },
      onToast: (message) => this.toast(message),
      // fun(250) 多星对比：优先用显式天体；生成器场景用质量区间采样代表星
      onRequestMultiStar: () => {
        const bodies = this.bodiesOverride ?? this.lastConfig?.bodies ?? [];
        const explicit = bodies
          .map((b, i) => ({ mass: b.mass, name: `#${i + 1} ${b.mass.toFixed(2)} M☉` }))
          .filter((s) => s.mass > 0)
          .sort((a, b) => b.mass - a.mass)
          .slice(0, 8);
        if (explicit.length >= 2) return explicit;
        // 生成器场景：按初始质量区间取 6 个代表质量，覆盖 O/B/A/F/G/K 演化路径
        const init = this.panel.state.init;
        const lo = Math.max(0.1, init.massMin);
        const hi = Math.max(lo * 1.2, init.massMax);
        const palette = ['#7dd3fc', '#fbbf24', '#f472b6', '#5eead4', '#a78bfa', '#fb923c'];
        const out = [];
        for (let i = 0; i < 6; i++) {
          const mass = hi - ((hi - lo) * i) / 5;
          out.push({ mass, name: `${mass.toFixed(2)} M☉`, color: palette[i] });
        }
        return out;
      },
    });

    this.client.onFrame = (frame) => {
      this.snapshot = frame.snapshot;
      this.diagnostics = frame.diagnostics;
      if (!this.client.isBusy) {
        if (this.pendingBodiesLoad) {
          this.pendingBodiesLoad = false;
          this.client.requestBodies();
        } else if (this.pendingBodiesExport) {
          this.client.requestBodies();
        }
      }
    };
    this.client.onEvents = (items) => {
      this.panel.pushEvents(items);
      this.pluginsPanel?.manager.dispatchEvent('events', items);
      // 演化音效：超新星最响，其他相位推进用柔和提示；限流避免事件风暴刷音
      if (items.some((e) => /超新星|Supernova/.test(e.text))) this.sound.play('supernova');
      else if (items.length) this.sound.play('phase');
    };
    this.client.onCheckpoint = (raw) => {
      const finish = this.pendingCheckpointExport;
      this.pendingCheckpointExport = null;
      if (finish) finish(raw);
    };
    this.client.onMetrics = (sample) => {
      this.panel.metricsPanel.push(sample);
      if (this.embedHost) this.embedHost.emit('progress', { time: sample.time, step: sample.step });
      this.onEmbedProgress?.(sample.time);
    };
    this.client.onPerf = (sample) => this.panel.perfPanel.update(sample);
    this.client.onTrail = (t) => this.downloadTrailCsv(t);
    this.client.onError = (message) => this.toast(`物理内核异常：${message}`, 'critical');
    this.workerWatchdog = new WorkerWatchdog(30_000, () => {
      this.toast('物理内核 30 秒无响应，可能存在病态配置（如极小软化 + 极大质量），建议重置或降低规模。', 'critical', 9000);
    });
    this.client.onBodies = (bodies) => {
      const pending = this.pendingBodiesExport;
      this.pendingBodiesExport = null;
      pending?.(bodies);
      if (this.loadIntoEditor) {
        this.loadIntoEditor = false;
        this.panel.setBodies(bodies);
        this.panel.setEditorStatus(`已从当前模拟载入 ${bodies.length} 条数据，可逐条修改。`, 'ok');
      }
    };

    // 多人协作：面板 + 客户端
    this.collabPanel = new CollabPanel(this.panel.root, {
      onJoin: (room, name, role) => this.collabJoin(room, name, role),
      onLeave: () => this.collabLeave(),
      onClaim: () => this.collab?.claimControl(),
      onRename: (name) => this.collab?.rename(name),
      onChat: (text) => this.collab?.publishChat(text),
      onApproveClaim: (id) => this.collab?.approveClaim(id),
    });
    const roomFromUrl = new URLSearchParams(location.search).get('room');
    if (roomFromUrl) this.collabPanel.prefillRoom(roomFromUrl);
    this.collab = new CollabClient(defaultRelayUrl(), {
      onStatus: (status, text) => this.collabPanel.setStatus(status, text),
      onRoster: (members) => this.onRoster(members),
      onSystem: (text) => this.notify(`协作：${text}`),
      onConfig: (cfg) => this.onRemoteConfig(cfg),
      onRun: (run) => this.onRemoteRun(run),
      onCamera: (cam) => this.onRemoteCamera(cam),
      onCursor: () => undefined, // 光标显示属可选增强，当前不渲染
      onRequestState: () => ({
        config: this.currentConfig(),
        run: { playing: this.playing, speed: this.speed },
        camera: { cx: this.camera.cx, cy: this.camera.cy, zoom: this.camera.zoom },
      }),
      onError: (text) => this.toast(`协作错误：${text}`, 'warn'),
      onSnapshot: (snap) => this.onRemoteSnapshot(snap),
      onChat: (msg) => this.collabPanel.appendChat(msg.text, msg.from, this.selfId),
      onClaimRequest: (from, name) => this.notify(`协作：${name} 申请主控权（可在成员列表批准）`),
    });
    this.collabPanel.attach(this.collab);

    // 开发者登录：顶栏徽标 + 登录弹窗；登录后解锁额外控制权
    const topMeta = document.querySelector('.topbar-meta');
    if (topMeta) {
      this.loginPanel = new LoginPanel(topMeta as HTMLElement, this.auth, (auth) => this.onAuthChanged(auth));
      // 音效开关（🔊/🔇）与教程重开（?）
      const soundBtn = el('button', 'badge badge--help', this.sound.enabled ? '🔊 音效' : '🔇 静音');
      soundBtn.type = 'button';
      soundBtn.id = 'btn-sound';
      soundBtn.addEventListener('click', () => {
        this.sound.setEnabled(!this.sound.enabled);
        soundBtn.textContent = this.sound.enabled ? '🔊 音效' : '🔇 静音';
        if (this.sound.enabled) this.sound.play('click');
      });
      // 背景音乐：按钮切换开关，音量滑杆常驻小面板
      const musicBtn = el('button', 'badge badge--help', this.sound.musicEnabled ? '🎵 音乐' : '🎵 关');
      musicBtn.type = 'button';
      musicBtn.id = 'btn-music';
      musicBtn.title = '背景音乐开关（PhET 风格舒缓循环）';
      musicBtn.addEventListener('click', () => {
        this.sound.setMusicEnabled(!this.sound.musicEnabled);
        this.sound.unlock();
        musicBtn.textContent = this.sound.musicEnabled ? '🎵 音乐' : '🎵 关';
        musicBtn.classList.toggle('is-off', !this.sound.musicEnabled);
      });
      musicBtn.classList.toggle('is-off', !this.sound.musicEnabled);
      const musicVol = el('input') as HTMLInputElement;
      musicVol.type = 'range';
      musicVol.min = '0';
      musicVol.max = '100';
      musicVol.step = '1';
      musicVol.value = String(Math.round(this.sound.musicVolume * 100));
      musicVol.id = 'music-volume';
      musicVol.className = 'music-volume';
      musicVol.title = `音乐音量 ${musicVol.value}%`;
      musicVol.addEventListener('input', () => {
        this.sound.setMusicVolume(Number(musicVol.value) / 100);
        musicVol.title = `音乐音量 ${musicVol.value}%`;
      });
      const tutorialBtn = el('button', 'badge badge--help', '? 教程');
      tutorialBtn.type = 'button';
      tutorialBtn.id = 'btn-tutorial';
      tutorialBtn.addEventListener('click', () => this.tutorial.start());
      topMeta.append(soundBtn, musicBtn, musicVol, tutorialBtn);
      applyStaticHostNotice(location.hostname);
    }

    // 教程实例先创建，启动时机由入口页回调决定
    this.tutorial = new Tutorial(() => this.sound.play('success'));

    // fun(250) 后续：启动入口页（访客 / 登录 / 注册）
    this.welcome = new WelcomeOverlay(document.body, this.auth, {
      onEnter: (mode) => {
        this.welcomeMode = mode;
        setSceneOwner(this.auth.current?.name ?? null);
        this.collabPanel.setGuestBlocked(mode === 'guest');
        // fun(250) 第五轮：协作昵称自动使用登录用户名
        if (this.auth.current?.name) this.collabPanel.setLoginName(this.auth.current.name);
        this.notify(mode === 'guest'
          ? '已以访客身份进入：模拟功能全部可用，多人协作需登录'
          : `已登录：${this.auth.current?.name ?? '用户'}`);
        // 入口关闭后再启动教程，避免两个弹窗叠加
        if (Tutorial.shouldAutoStart()) {
          window.setTimeout(() => { this.tutorial.start(); this.sound.play('tutorial'); }, 600);
        }
      },
    });
    // 身份始终由顶栏开发者登录决定（模块页不拦截身份）
    this.welcomeMode = this.auth.isDeveloper ? 'developer' : (this.auth.current ? 'user' : 'guest');
    setSceneOwner(this.auth.current?.name ?? null);
    this.collabPanel.setGuestBlocked(this.welcomeMode === 'guest');
    if (this.auth.current?.name) this.collabPanel.setLoginName(this.auth.current.name);

    // fun(250) 启动模块选择页：选择后才进入主界面
    this.moduleLauncher = new ModuleLauncher(document.body, {
      onSelect: (module) => this.enterModule(module),
    });
    // 顶栏「⊞ 模块」按钮，随时重开模块页
    if (topMeta) {
      const moduleBtn = el('button', 'badge badge--help', '⊞ 模块');
      moduleBtn.type = 'button';
      moduleBtn.id = 'btn-modules';
      moduleBtn.title = '重新打开模块选择页';
      moduleBtn.addEventListener('click', () => this.moduleLauncher.reset());
      topMeta.append(moduleBtn);
    }
    const saved = savedModule();
    if (saved) {
      const m = LAUNCH_MODULE_BY_ID.get(saved);
      if (m) this.applyModule(m);
      else this.moduleLauncher.show();
      this.startTutorialAfterEntry();
    } else {
      this.moduleLauncher.show();
    }

    // 期 6：体验增强——启动时恢复上次的动效/反馈设置（惰性，不建面板）
    if (FEATURES.uxPolish) {
      void import('../features/ux-polish/state').then(({ loadState, applyState }) => {
        applyState(loadState());
      }).catch(() => { /* 设置未加载不影响主界面 */ });
    }

    // 新手教程：由模块页回调启动，避免弹窗叠加

    const host: EnhancedHost = {
      canvas,
      camera: this.camera,
      getConfig: () => this.currentConfig(),
      applyConfig: (cfg, label) => this.applyExternalConfig(cfg, label),
      getSnapshot: () => this.snapshot
        ? {
            vertex: this.snapshot.vertex,
            count: this.snapshot.count,
            dimensions: this.snapshot.dimensions,
            starTypes: this.snapshot.starTypes,
            weight: this.snapshot.weight,
            width: this.renderer.cssWidth || window.innerWidth,
            height: this.renderer.cssHeight || window.innerHeight,
          }
        : null,
      addBodies: (bodies) => this.client.addBodies(bodies),
      removeBody: (index) => {
        if (!this.client.removeBody(index)) this.toast('内核忙碌，稍后重试', 'warn');
      },
      removeDrift: (center) => { void this.client.removeDrift(center); },
      exportTrail: () => this.exportTrailCsv(),
      toast: (m, l) => this.toast(m, l ?? 'info'),
    };
    this.fieldOverlay = new FieldOverlay(document.body);
    this.client.onField = (f) => this.fieldOverlay.set(f.size, f.data);
    this.interactions = new CanvasInteractions(host);
    new TouchGestures(canvas, this.camera, (x, y) => {
      const w = this.camera.screenToWorldPlane(x, y, canvas.clientWidth, canvas.clientHeight);
      const cfg = this.currentConfig();
      this.client.addBodies([{
        x: w.x, y: w.y, z: cfg.dimensions === 3 ? w.z : 0,
        vx: 0, vy: 0, vz: 0, mass: cfg.init.massMax || 1,
      }]);
      this.sound.play('create');
      this.toast('触屏：已在长按位置创建静止天体');
    });
    this.recorder = new Recorder(canvas);
    this.recorder.setOnState((active) => {
      const btn = document.getElementById('btn-record');
      if (btn) btn.textContent = active ? '停止录制' : preferredVideoFormat().label;
    });
    this.bindUi(canvas);
    this.registerShortcuts();
    this.help = new HelpOverlay(this.shortcuts);
    this.shortcuts.attach();
    this.updateCameraOffset();
    this.panel.refreshStrategy();
    (window as unknown as Record<string, unknown>).__nbody = {
      app: this,
      client: this.client,
      debug: () => ({
        playing: this.playing,
        busy: this.client.isBusy,
        step: this.diagnostics?.step,
        bounds: this.snapshot?.bounds3,
        points: this.snapshot?.count,
        selection: this.selection?.index ?? null,
        follow: this.camera.followTarget,
        undo: this.history.undoLabel,
        redo: this.history.redoLabel,
        simulated: this.diagnostics?.simulated,
        requested: this.diagnostics?.requested,
        hasBodiesOverride: !!this.bodiesOverride,
      }),
    };
    void this.bootstrapFromHash();
    void import('../db/desktop').then(({ attachDesktopBridge, defaultProjectExport }) => {
      attachDesktopBridge({
        applyConfig: (raw, label) => {
          const check = validateConfig(raw);
          if (check.ok && check.config) this.applyExternalConfig(check.config, label);
          else this.toast(`桌面文件校验失败：${check.errors[0] ?? '格式无效'}`, 'critical');
        },
        getProjectForExport: async () => {
          const cfg = this.currentConfig();
          const name = cfg.meta?.name || 'nbody-project';
          return defaultProjectExport(cfg, name);
        },
        onError: (msg) => this.toast(msg, 'critical'),
        onStatus: (msg) => this.notify(msg),
      });
    });
  }

  /** E1：从 URL hash 载入分享配置。 */
  private async bootstrapFromHash(): Promise<void> {
    const text = await readShareHash();
    if (text) {
      this.acceptConfig(parseConfigText(text), '分享链接');
      history.replaceState(null, '', location.pathname + location.search);
      this.toast('已从分享链接载入配置', 'ok');
      return;
    }
    void this.rebuild(true);
  }

  private async rebuild(fitCamera: boolean): Promise<void> {
    // 客户端防护：防止连续点击/脚本高频触发导致 Worker 任务堆积
    if (!this.rebuildLimiter.allow()) {
      this.toast('操作过于频繁，请稍后再试', 'warn');
      return;
    }
    this.setBusy(true);
    this.workerWatchdog?.kick();
    try {
      const info = await this.client.init(
        this.panel.state.init,
        this.panel.state.physics,
        this.panel.state.view,
        this.bodiesOverride ?? undefined,
      );
      this.snapshot = info.snapshot;
      this.diagnostics = info.diagnostics;
      this.panel.metricsPanel.clear();
      this.panel.clearEvents();
      this.replayFrames.length = 0;
      this.replayIndex = -1;
      this.replayActive = false;
      this.camera.dimensions = this.panel.state.physics.dimensions;
      this.panel.setDirty(false);
      if (fitCamera) this.fitView();
      if (!this.bootDone) {
        this.bootDone = true;
        this.boot.classList.add('hidden');
      }
      if (info.strategy.tier >= 4) {
        for (const n of info.strategy.notices) this.toast(n.text, 'critical', 9000);
      }
      this.toast(
        `已就绪：${info.strategy.label} · ${info.strategy.simulated.toLocaleString('en-US')} 体 · ${this.bodiesOverride ? '逐体配置' : '生成器'} · 构建 ${info.buildMs.toFixed(0)} ms`,
        'ok',
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.toast(`初始化失败：${message}`, 'critical');
      this.showFatal(message);
    } finally {
      this.workerWatchdog?.disarm();
      this.setBusy(false);
    }
  }

  private setBusy(busy: boolean): void {
    this.playBtn.disabled = busy;
    this.stepBtn.disabled = busy;
    this.resetBtn.disabled = busy;
  }

  private apply(): void {
    void this.rebuild(true);
    this.publishConfig();
  }

  private reset(): void {
    this.bodiesOverride = null;
    void this.rebuild(true);
  }

  private updateCameraOffset(): void {
    const panel = document.getElementById('panel');
    const wide = window.innerWidth > 860;
    if (document.body.classList.contains('presentation-mode')) {
      this.camera.offsetX = 0;
      this.camera.offsetY = 0;
      return;
    }
    if (wide) {
      this.camera.offsetX = panel ? (16 + panel.offsetWidth) / 2 : 0;
      this.camera.offsetY = 0;
      return;
    }
    const topH = document.querySelector('.topbar')?.getBoundingClientRect().height ?? 54;
    const p = panel?.getBoundingClientRect();
    if (p && p.top > window.innerHeight * 0.4) {
      // 竖屏底部抽屉：视口中心对齐可见画布区，避免天体被抽屉遮住
      this.camera.offsetX = 0;
      this.camera.offsetY = (topH + p.top) * 0.5 - window.innerHeight * 0.5;
    } else if (p && p.left > window.innerWidth * 0.4) {
      // 横屏右侧抽屉：视口中心左移，画布保持合理比例
      this.camera.offsetX = p.left * 0.5 - window.innerWidth * 0.5;
      this.camera.offsetY = topH * 0.5;
    } else {
      this.camera.offsetX = 0;
      this.camera.offsetY = 0;
    }
  }

  private fitView(): void {
    if (!this.snapshot) return;
    this.updateCameraOffset();
    const w = this.renderer.cssWidth || window.innerWidth;
    const h = this.renderer.cssHeight || window.innerHeight;
    // 少体：快照用真实包围盒，直接取景；大规模：用分位数包络忽略离群点
    if (this.snapshot.simulated <= 10) {
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      const v = this.snapshot.vertex;
      const useZ = this.snapshot.dimensions === 3;
      for (let i = 0; i < this.snapshot.count; i++) {
        const o = i * 5;
        minX = Math.min(minX, v[o]); maxX = Math.max(maxX, v[o]);
        minY = Math.min(minY, v[o + 1]); maxY = Math.max(maxY, v[o + 1]);
        if (useZ) { minZ = Math.min(minZ, v[o + 2]); maxZ = Math.max(maxZ, v[o + 2]); }
      }
      if (Number.isFinite(minX)) {
        const pad = Math.max((maxX - minX), (maxY - minY), 2) * 0.25;
        if (useZ) {
          this.camera.fit3([minX - pad, minY - pad, minZ - pad, maxX + pad, maxY + pad, maxZ + pad], w, h);
        } else {
          this.camera.fit([minX - pad, minY - pad, maxX + pad, maxY + pad], w, h);
        }
        return;
      }
    }
    if (this.snapshot.dimensions === 3) this.camera.fit3(this.snapshot.bounds3, w, h);
    else this.camera.fit(this.snapshot.bounds, w, h);
  }

  private setPlaying(playing: boolean): void {
    if (!this.applyingRemote && this.collab?.connected && this.collabPanel.isController()) {
      this.collab.publishRun({ playing, speed: this.speed });
    }
    this.playing = playing;
    this.playLabel.textContent = playing ? '暂停' : '继续';
    this.playIcon.textContent = playing ? '⏸' : '▶';
    this.playBtn.classList.toggle('btn--primary', playing);
  }

  private bindUi(canvas: HTMLCanvasElement): void {
    this.playBtn.addEventListener('click', () => this.setPlaying(!this.playing));
    this.stepBtn.addEventListener('click', () => {
      this.setPlaying(false);
      this.client.advance(1);
    });
    this.resetBtn.addEventListener('click', () => this.reset());

    this.speedInput.addEventListener('input', () => {
      this.speed = Number(this.speedInput.value);
      this.updateSpeedLabel();
    });
    this.updateSpeedLabel();

    const helpBtn = document.getElementById('btn-help');
    helpBtn?.addEventListener('click', () => this.help.toggle());

    // fun(300) 第六轮：天体常驻标签层（默认关闭，UI 开关控制）
    const stage = document.getElementById('stage');
    if (stage?.parentElement) {
      this.bodyLabels = new BodyLabels(stage.parentElement);
    }

    // fun(300) 第六轮：演示模式按钮（整屏可见变化）
    const presentBtn = document.getElementById('btn-presentation');
    presentBtn?.addEventListener('click', () => {
      const on = togglePresentation();
      presentBtn.textContent = on ? '▣ 退出演示' : '▣ 演示';
      this.updateCameraOffset();
      this.toast(on ? '演示模式：已隐藏编辑控件' : '已退出演示模式', 'info');
    });

    // 相机拖拽由 CanvasInteractions 统一派发（A1/A2/A3 共享手势）；
    // 这里只保留滚轮缩放与双击，避免两个 pointerdown 监听器互相竞争。
    this.interactions!.onCameraGesture = (dx, dy) => {
      if (this.camera.dimensions === 3) this.camera.rotate(dx, dy);
      else this.camera.panPixels(dx, dy);
      this.camera.followTarget = null;
    };

    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.camera.followTarget = null;
      const rect = canvas.getBoundingClientRect();
      this.camera.zoomAt(
        e.clientX - rect.left,
        e.clientY - rect.top,
        Math.exp(-e.deltaY * 0.0015),
        rect.width,
        rect.height,
      );
    }, { passive: false });

    canvas.addEventListener('dblclick', () => this.fitView());

    document.addEventListener('visibilitychange', () => { this.lastTime = performance.now(); });
    window.addEventListener('resize', () => this.updateCameraOffset());
    this.setupQuickSelectors();
    this.bindPanelGrip();
  }

  /** 运行时控制台下拉框：模块快捷切换 + 参数分区跳转（手机端常驻）。 */
  private setupQuickSelectors(): void {
    const quick = document.getElementById('mobile-quick-select') as HTMLSelectElement | null;
    if (quick) {
      quick.replaceChildren();
      const placeholder = el('option', '', '☰ 快捷切换') as HTMLOptionElement;
      placeholder.value = '';
      quick.append(placeholder);
      for (const m of ALL_LAUNCH_MODULES) {
        const o = el('option', '', `${m.icon} ${m.name}`) as HTMLOptionElement;
        o.value = m.id;
        quick.append(o);
      }
      quick.addEventListener('change', () => {
        const m = LAUNCH_MODULES.find((x) => x.id === quick.value);
        if (m) {
          this.applyModule(m);
          this.syncQuickSelect(m.id);
          return;
        }
        const extra = EXTRA_LAUNCH_MODULES.find((x) => x.id === quick.value);
        if (extra) {
          void this.openPlatformModule(extra.action as Parameters<typeof this.openPlatformModule>[0]);
          this.syncQuickSelect(extra.id);
        }
      });
      const current = savedModule();
      if (current) this.syncQuickSelect(current);
    }

    const secSel = document.getElementById('console-section-select') as HTMLSelectElement | null;
    const panelBody = document.getElementById('panel-body');
    if (secSel && panelBody) {
      const refresh = () => {
        const secs = [...panelBody.querySelectorAll('.section')] as HTMLElement[];
        const current = secSel.value;
        secSel.replaceChildren();
        const ph = el('option', '', '▾ 跳转参数分区') as HTMLOptionElement;
        ph.value = '';
        secSel.append(ph);
        for (const s of secs) {
          const title = s.querySelector('.section-title')?.textContent?.trim();
          if (!title || !s.id) continue;
          const o = el('option', '', title) as HTMLOptionElement;
          o.value = s.id;
          secSel.append(o);
        }
        if (current && [...secSel.options].some((o) => o.value === current)) secSel.value = current;
      };
      refresh();
      new MutationObserver(refresh).observe(panelBody, { childList: true });
      secSel.addEventListener('change', () => {
        const target = secSel.value ? document.getElementById(secSel.value) : null;
        if (!target) return;
        target.dataset.collapsed = 'false';
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        secSel.value = '';
      });
    }
  }

  /** 抽屉高度档位：收起 / 标准 / 展开，点击后重新对齐取景。 */
  private bindPanelGrip(): void {
    const panel = document.getElementById('panel');
    const grip = document.getElementById('panel-grip');
    if (!panel || !grip) return;
    const order = ['normal', 'compact', 'expanded'];
    const labels: Record<string, string> = { compact: '⇕ 收起', normal: '⇕ 标准', expanded: '⇕ 展开' };
    const sync = () => { grip.textContent = labels[panel.dataset.mobileSize || 'normal'] ?? '⇕ 控制台'; };
    panel.dataset.mobileSize = 'normal';
    document.body.dataset.panelSize = 'normal';
    sync();
    grip.addEventListener('click', () => {
      const idx = order.indexOf(panel.dataset.mobileSize || 'normal');
      const size = order[(idx + 1) % order.length];
      panel.dataset.mobileSize = size;
      document.body.dataset.panelSize = size;
      sync();
      window.dispatchEvent(new Event('resize'));
    });
  }

  private syncQuickSelect(id: string): void {
    const quick = document.getElementById('mobile-quick-select') as HTMLSelectElement | null;
    if (quick && ALL_LAUNCH_MODULES.some((m) => m.id === id)) quick.value = id;
  }

  // ------------------------------------------------------------ 快捷键

  private def(
    id: string,
    combo: string,
    label: string,
    group: string,
    handler: () => void,
    extra: Partial<ShortcutDefinition> = {},
  ): ShortcutDefinition {
    return { id, combo, label, group, handler: () => handler(), ...extra };
  }

  private registerShortcuts(): void {
    const p = this.panel;
    const list: ShortcutDefinition[] = [
      // 模拟控制
      this.def('play-pause', 'Space', '播放 / 暂停', '模拟控制', () => {
        this.setPlaying(!this.playing);
        this.notify(this.playing ? '已继续模拟' : '已暂停模拟');
      }),
      this.def('reset', 'KeyR', '重置初始条件', '模拟控制', () => {
        this.reset();
        this.notify('已重置为初始条件');
      }),
      this.def('step', 'ArrowRight', '单步推进', '模拟控制', () => {
        this.setPlaying(false);
        this.stepBy(1);
        this.notify('已单步推进 1 步');
      }),
      this.def('step10', 'Shift+ArrowRight', '快进 10 步', '模拟控制', () => {
        this.setPlaying(false);
        this.stepBy(10);
        this.notify('已快进 10 步');
      }),
      this.def('speed-up', 'Equal', '速度 +0.25×', '模拟控制', () => {
        this.adjustSpeed(0.25);
        this.notify(`速度 ${this.speed.toFixed(2)}×`);
      }),
      this.def('speed-down', 'Minus', '速度 -0.25×', '模拟控制', () => {
        this.adjustSpeed(-0.25);
        this.notify(`速度 ${this.speed.toFixed(2)}×`);
      }),
      this.def('speed-reset', 'Digit0', '速度恢复 1×', '模拟控制', () => {
        this.setSpeed(1);
        this.notify('速度已恢复为 1×');
      }),
      this.def('apply', 'Ctrl+Enter', '应用面板参数 / JSON', '模拟控制', () => {
        this.apply();
        this.notify('已应用并重建');
      }, { allowInInput: true }),

      // 相机
      this.def('fit', 'KeyF', '自适应取景', '相机', () => {
        this.fitView();
        this.notify('视图已自适应');
      }),
      this.def('reset-rotation', 'Shift+F', '重置 3D 旋转', '相机', () => {
        this.resetRotation();
        this.notify('3D 视角已复位');
      }),
      this.def('pan-up', 'KeyW', '视野上移', '相机', () => this.panBy(0, -45)),
      this.def('pan-left', 'KeyA', '视野左移', '相机', () => this.panBy(45, 0)),
      this.def('pan-down', 'KeyS', '视野下移', '相机', () => this.panBy(0, 45)),
      this.def('pan-right', 'KeyD', '视野右移', '相机', () => this.panBy(-45, 0)),
      this.def('rotate-left', 'KeyQ', '3D 左旋', '相机', () => this.rotateBy(-45, 0)),
      this.def('rotate-right', 'KeyE', '3D 右旋', '相机', () => this.rotateBy(45, 0)),
      this.def('tilt-down', 'KeyZ', '3D 下俯', '相机', () => this.rotateBy(0, -35)),
      this.def('tilt-up', 'KeyC', '3D 上仰', '相机', () => this.rotateBy(0, 35)),
      this.def('zoom-in', 'BracketRight', '放大', '相机', () => this.zoomBy(1.2)),
      this.def('zoom-out', 'BracketLeft', '缩小', '相机', () => this.zoomBy(1 / 1.2)),
      this.def('view-preset-1', 'Digit1', '视角预设：俯视', '相机', () => {
        this.setViewPreset(0);
        this.notify('视角：俯视');
      }),
      this.def('view-preset-2', 'Digit2', '视角预设：侧视', '相机', () => {
        this.setViewPreset(1);
        this.notify('视角：侧视');
      }),
      this.def('view-preset-3', 'Digit3', '视角预设：等轴', '相机', () => {
        this.setViewPreset(2);
        this.notify('视角：等轴');
      }),
      this.def('view-home', 'Home', '回到原点视图', '相机', () => {
        this.fitView();
        this.notify('已回到全景视图');
      }),

      // 显示
      this.def('toggle-glow', 'KeyH', '辉光开关', '显示', () => {
        p.toggleGlow();
        this.notify(`辉光：${p.state.view.glow ? '开' : '关'}`);
      }),
      this.def('toggle-grid', 'KeyG', '网格开关', '显示', () => {
        p.toggleGrid();
        this.notify(`网格：${p.state.view.showGrid ? '开' : '关'}`);
      }),
      this.def('toggle-trails', 'KeyT', '轨迹开关', '显示', () => {
        p.toggleTrails();
        this.notify(`轨迹：${p.state.view.trails ? '开' : '关'}`);
      }),
      this.def('cycle-color', 'KeyV', '切换颜色映射', '显示', () => {
        p.cycleColorMode();
        this.notify(`配色：${p.state.view.colorMode}`);
      }),
      this.def('toggle-hud', 'KeyN', '显示 / 隐藏 HUD', '显示', () => {
        const hudEl = document.getElementById('hud');
        hudEl?.classList.toggle('hud-hidden');
        this.notify('HUD 显示状态已切换');
      }),
      this.def('toggle-editor-section', 'KeyB', '展开 / 折叠逐条编辑器', '显示', () => {
        p.toggleSection('逐条设置天体数据');
      }),
      this.def('toggle-json-section', 'KeyJ', '展开 / 折叠 JSON 配置', '显示', () => {
        p.toggleSection('JSON 配置');
      }),
      this.def('toggle-stellar-log', 'Shift+KeyE', '展开 / 折叠演化日志与分析', '显示', () => {
        p.toggleSection('分析诊断与性能');
        this.notify('演化日志与分析面板已切换');
      }),

      // 物理
      this.def('toggle-dim', 'KeyU', '切换 2D / 3D', '物理', () => {
        p.cycleDimension();
        this.notify(`维度：${p.state.physics.dimensions}D`);
      }),
      this.def('cycle-engine', 'KeyY', '切换求解引擎', '物理', () => {
        p.cycleEngine();
        this.notify(`引擎：${p.state.physics.engine}`);
      }),
      this.def('toggle-integrator', 'KeyI', '切换积分器', '物理', () => {
        p.cycleIntegrator();
        this.notify(`积分器：${p.state.physics.integrator}`);
      }),
      this.def('cycle-collision', 'KeyM', '切换碰撞模式', '物理', () => {
        p.cycleCollision();
        this.notify(`碰撞：${p.state.physics.collision}`);
      }),
      this.def('cycle-sampling', 'KeyO', '切换采样策略', '物理', () => {
        p.cycleSampling();
        this.notify(`采样：${p.state.physics.sampling}`);
      }),
      this.def('theta-down', 'Comma', '精度提高（θ -0.05）', '物理', () => {
        p.adjustTheta(-0.05);
        this.notify(`θ = ${p.state.physics.theta.toFixed(2)}`);
      }),
      this.def('theta-up', 'Period', '精度降低（θ +0.05）', '物理', () => {
        p.adjustTheta(0.05);
        this.notify(`θ = ${p.state.physics.theta.toFixed(2)}`);
      }),

      // 配置与编辑
      this.def('export-json', 'Ctrl+S', '导出完整 JSON', '配置与编辑', () => {
        this.exportConfig('json');
        this.notify('已导出完整 JSON');
      }, { allowInInput: true }),
      this.def('export-gz', 'Ctrl+Shift+S', '导出 gzip 配置', '配置与编辑', () => {
        this.exportConfig('gz');
        this.notify('已导出 gzip 配置');
      }, { allowInInput: true }),
      this.def('export-params', 'Ctrl+Alt+S', '仅导出参数', '配置与编辑', () => {
        this.exportConfig('params');
        this.notify('已生成仅参数配置');
      }, { allowInInput: true }),
      this.def('import-file', 'Ctrl+O', '选择配置文件导入', '配置与编辑', () => {
        document.getElementById('config-file')?.click();
        p.toggleSection('JSON 配置');
      }, { allowInInput: true }),
      this.def('focus-count', 'Ctrl+K', '定位天体数量输入', '配置与编辑', () => {
        document.getElementById('count-input')?.focus();
      }, { allowInInput: true }),
      this.def('focus-editor', 'Ctrl+B', '定位逐条编辑器', '配置与编辑', () => {
        const sectionOpen = p.toggleSection('逐条设置天体数据');
        void sectionOpen;
        document.getElementById('be-x')?.focus();
        this.notify('已定位到逐条编辑器');
      }, { allowInInput: true }),
      this.def('load-bodies', 'Ctrl+L', '从模拟载入逐条数据', '配置与编辑', () => {
        document.getElementById('be-load')?.click();
      }, { allowInInput: true }),

      // 新增功能
      this.def('delete-body', 'Delete', '删除选中天体', '配置与编辑', () => {
        if (!this.interactions.deleteSelected()) this.notify('尚未选中天体');
      }),
      this.def('follow-body', 'KeyX', '跟随选中天体', '相机', () => {
        if (!this.interactions.followSelected()) this.notify('尚未选中天体');
      }),
      this.def('undo', 'Ctrl+Z', '撤销配置变更', '配置与编辑', () => this.undo(), { allowInInput: true }),
      this.def('redo', 'Ctrl+Y', '重做配置变更', '配置与编辑', () => this.redo(), { allowInInput: true }),
      this.def('share-link', 'Ctrl+Shift+C', '复制分享链接', '配置与编辑', () => void this.shareLink(), { allowInInput: true }),
      this.def('export-png', 'Ctrl+P', '导出 PNG 快照', '配置与编辑', () => this.exportPng(), { allowInInput: true }),
      this.def('replay-back', 'Shift+BracketLeft', '回放上一帧', '显示', () => this.replay(-1)),
      this.def('replay-fwd', 'Shift+BracketRight', '回放下一帧', '显示', () => this.replay(1)),
      this.def('field-overlay', 'KeyL', '势场热力图开关', '显示', () => {
        const on = this.fieldOverlay.toggle();
        if (on) this.client.requestField();
        this.notify(`势场热力图：${on ? '开' : '关'}`);
      }),

      // 帮助
      // R31–R35 自主批次
      this.def('remove-drift', 'Shift+Home', '消除质心漂移', '配置与编辑', () => {
        if (!this.client.removeDrift(false)) this.toast('内核忙碌，请稍后重试', 'warn');
        else this.toast('已消除质心漂移');
      }),
      this.def('reset-physics', 'Ctrl+Shift+R', '重置物理参数到默认', '配置与编辑', () => {
        this.panel.applyConfigToState({
          ...this.currentConfig(),
          physics: { ...DEFAULT_PHYSICS },
        });
        this.apply();
        this.notify('已重置物理参数');
      }, { allowInInput: true }),
      this.def('export-trail', 'KeyP', '导出轨迹 CSV', '配置与编辑', () => this.exportTrailCsv()),
      this.def('toggle-record', 'Shift+P', '切换 MP4 录制', '配置与编辑', () => this.recorder.toggle((m) => this.toast(m))),
      this.def('share-link-alias', 'Ctrl+D', '复制分享链接（别名）', '配置与编辑', () => void this.shareLink(), { allowInInput: true }),

      this.def('presentation', 'F10', '演示模式（隐藏编辑控件）', '帮助', () => {
        const on = togglePresentation();
        const btn = document.getElementById('btn-presentation');
        if (btn) btn.textContent = on ? '▣ 退出演示' : '▣ 演示';
        this.toast(on ? '演示模式：已隐藏编辑控件' : '已退出演示模式', 'info');
      }),
      this.def('help', '?', '打开 / 关闭快捷键帮助', '帮助', () => this.help.toggle()),
      this.def('help-f1', 'F1', '打开 / 关闭快捷键帮助', '帮助', () => this.help.toggle(), {
        allowInInput: true,
      }),
      this.def('escape', 'Escape', '关闭帮助 / 取消编辑', '帮助', () => {
        if (this.help.visible) {
          this.help.hide();
          return;
        }
        const cancel = document.getElementById('be-cancel') as HTMLButtonElement | null;
        if (cancel && cancel.style.display !== 'none') cancel.click();
        else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      }, { allowInInput: true, preventDefault: false }),
    ];

    this.shortcuts.register(list);
    const conflicts = this.shortcuts.conflicts();
    if (conflicts.length) console.warn('[shortcuts] 冲突：', conflicts);
  }

  private updateSpeedLabel(): void {
    this.speedLabel.textContent = `${this.speed.toFixed(2).replace(/\.00$/, '.0')}×`;
  }

  private setSpeed(value: number): void {
    this.speed = Math.min(16, Math.max(0.05, value));
    this.speedInput.value = String(this.speed);
    this.updateSpeedLabel();
  }

  private adjustSpeed(delta: number): void {
    this.setSpeed(Math.round((this.speed + delta) * 100) / 100);
  }

  private stepBy(steps: number): void {
    for (let i = 0; i < steps; i++) this.client.advance(1);
  }

  private zoomBy(factor: number): void {
    this.camera.zoom = Math.min(1e5, Math.max(1e-4, this.camera.zoom * factor));
  }

  private panBy(dx: number, dy: number): void {
    this.camera.panPixels(dx, dy);
  }

  private rotateBy(dx: number, dy: number): void {
    this.camera.rotate(dx, dy);
  }

  private resetRotation(): void {
    this.camera.yaw = -0.65;
    this.camera.pitch = 0.55;
    this.fitView();
  }

  private setViewPreset(index: number): void {
    const presets: Array<[number, number]> = [
      [0, 1.45],
      [Math.PI / 2, 0],
      [-Math.PI / 4, 0.6],
    ];
    const preset = presets[index] ?? presets[0];
    this.camera.yaw = preset[0];
    this.camera.pitch = preset[1];
    this.fitView();
  }

  private notify(message: string): void {
    this.toast(message, 'info', 1600);
  }

  // ------------------------------------------------------------ 增强功能

  /** 当前完整配置（供分享/撤销/环绕助手使用）。 */
  private currentConfig(): SimulationConfig {
    const base = this.lastConfig ?? configFromParams(
      this.panel.state.physics,
      this.panel.state.init,
      this.panel.state.view,
      { playing: this.playing, speed: this.speed },
    );
    return {
      ...base,
      schema: 'nbody-studio/v2',
      version: 2,
      dimensions: this.panel.state.physics.dimensions,
      physics: { ...this.panel.state.physics },
      init: { ...this.panel.state.init },
      view: { ...this.panel.state.view },
      run: { playing: this.playing, speed: this.speed },
      bodies: this.bodiesOverride ?? this.lastConfig?.bodies,
    };
  }

  /** 应用外部配置（预设 / 撤销 / 分享链接），统一走校验与重建。 */
  private applyExternalConfig(cfg: SimulationConfig, label: string): void {
    this.history.push(this.currentConfig(), label);
    this.acceptConfig({ ok: true, config: cfg, errors: [], warnings: [] }, label);
  }

  // ------------------------------------------------------------ 多人协作

  private collabJoin(room: string, name: string, role: 'host' | 'editor' | 'observer' = 'editor'): void {
    const url = new URL(location.href);
    url.searchParams.set('room', room);
    history.replaceState(null, '', url);
    this.collab?.join(room, name, role);
    this.toast(`正在加入协作房间「${room}」…`, 'info');
  }

  private collabLeave(): void {
    this.collab?.leave();
    const url = new URL(location.href);
    url.searchParams.delete('room');
    history.replaceState(null, '', url);
    this.notify('已退出协作房间');
  }

  /** fun(500)：晚加入者从房间快照恢复配置/播放/相机。 */
  private onRemoteSnapshot(snap: { config?: unknown; run?: { playing: boolean; speed: number }; camera?: { cx: number; cy: number; zoom: number } }): void {
    if (snap.config) this.onRemoteConfig(snap.config);
    if (snap.run) this.onRemoteRun(snap.run);
    if (snap.camera) this.onRemoteCamera(snap.camera);
    this.notify('协作：已从房间快照恢复当前状态');
  }

  private onRoster(members: Member[]): void {
    this.collabPanel.setMembers(members);
    const me = members.find((m) => m.name === this.nameInputValue()) ?? members.find((m) => m.id === this.selfId);
    const idInput = document.getElementById('collab-room') as HTMLInputElement | null;
    if (idInput && me) this.selfId = me.id;
    this.collabPanel.setSelfId(this.selfId);
  }

  private nameInputValue(): string {
    return (document.getElementById('collab-name') as HTMLInputElement | null)?.value ?? '';
  }

  private onRemoteConfig(cfg: unknown): void {
    const parsed = this.currentConfig();
    const merged = { ...parsed, ...(cfg as Partial<SimulationConfig>) };
    this.applyingRemote = true;
    try {
      this.acceptConfig({ ok: true, config: merged, errors: [], warnings: [] }, '协作同步');
      this.notify('已同步主控的配置');
    } finally {
      this.applyingRemote = false;
    }
  }

  private onRemoteRun(run: { playing: boolean; speed: number }): void {
    this.applyingRemote = true;
    try {
      this.setPlaying(!!run.playing);
      if (typeof run.speed === 'number') {
        this.speed = run.speed;
        if (this.speedInput) this.speedInput.value = String(run.speed);
      }
    } finally {
      this.applyingRemote = false;
    }
  }

  private onRemoteCamera(cam: { cx: number; cy: number; zoom: number }): void {
    if (!cam) return;
    if (typeof cam.cx === 'number') this.camera.cx = cam.cx;
    if (typeof cam.cy === 'number') this.camera.cy = cam.cy;
    if (typeof cam.zoom === 'number') this.camera.zoom = cam.zoom;
  }

  /** 配置变更后由 UI 调用，Broadcast 给房间。 */
  private publishConfig(): void {
    if (this.applyingRemote || !this.collab?.connected || !this.collabPanel.isController()) return;
    this.collab.publishConfig(this.currentConfig());
  }

  private applyPreset(id: string): void {
    const preset = presetById(id);
    if (!preset) return;
    this.applyExternalConfig(preset.build(), `预设：${preset.name}`);
    this.toast(`已载入预设「${preset.name}」`, 'ok');
  }

  /** 单体演化模式：按质量生成一颗恒星并载入，时间轴同步到该质量。 */
  /** 登录状态变化：开发者解锁实验控制（面板里插入一个 dev 分区）。 */
  /** 原创趣味功能：惰性加载并定位面板。 */
  private async openFeature(kind: 'slingshot' | 'scale-ruler' | 'constellation' | 'blackhole' | 'kepler' | 'lagrange' | 'lensing' | 'ux-polish' | 'lunar-lander' | 'meteor-defense' | 'stellar-quiz' | 'game-hub' | 'warp-runner' | 'docking' | 'rogue-voyage'): Promise<void> {
    try {
      if (kind === 'slingshot') {
        if (!FEATURES.slingshot) return;
        if (!this.slingshotPanel) {
          const { SlingshotPanel } = await import('../features/slingshot/panel');
          this.slingshotPanel = new SlingshotPanel(this.panelBody);
        }
        this.slingshotPanel.focus();
        this.notify('已进入：引力弹弓挑战');
      } else if (kind === 'scale-ruler') {
        if (!FEATURES.scaleRuler) return;
        if (!this.scaleRulerPanel) {
          const { ScaleRulerPanel } = await import('../features/scale-ruler/panel');
          this.scaleRulerPanel = new ScaleRulerPanel(this.panelBody);
        }
        this.scaleRulerPanel.focus();
        this.notify('已进入：宇宙尺度尺');
      } else if (kind === 'constellation') {
        if (!FEATURES.constellation) return;
        if (!this.constellationPanel) {
          const { ConstellationPanel } = await import('../features/constellation/panel');
          this.constellationPanel = new ConstellationPanel(this.panelBody);
        }
        this.constellationPanel.focus();
        this.notify('已进入：星座连线');
      } else if (kind === 'blackhole') {
        if (!FEATURES.blackhole) return;
        if (!this.blackholePanel) {
          const { BlackHolePanel } = await import('../features/blackhole/panel');
          this.blackholePanel = new BlackHolePanel(this.panelBody);
        }
        this.blackholePanel.focus();
        this.notify('已进入：黑洞吞噬模拟');
      } else if (kind === 'kepler') {
        if (!FEATURES.kepler) return;
        if (!this.keplerPanel) {
          const { KeplerLabPanel } = await import('../features/kepler/panel');
          this.keplerPanel = new KeplerLabPanel(this.panelBody);
        }
        this.keplerPanel.focus();
        this.notify('已进入：开普勒实验室');
      } else if (kind === 'lagrange') {
        if (!FEATURES.lagrange) return;
        if (!this.lagrangePanel) {
          const { LagrangePanel } = await import('../features/lagrange/panel');
          this.lagrangePanel = new LagrangePanel(this.panelBody);
        }
        this.lagrangePanel.focus();
        this.notify('已进入：拉格朗日点探索');
      } else if (kind === 'lensing') {
        if (!FEATURES.lensing) return;
        if (!this.lensingPanel) {
          const { LensingPanel } = await import('../features/lensing/panel');
          this.lensingPanel = new LensingPanel(this.panelBody);
        }
        this.lensingPanel.focus();
        this.notify('已进入：引力透镜');
      } else if (kind === 'ux-polish') {
        if (!FEATURES.uxPolish) return;
        if (!this.uxPolishPanel) {
          const { UxPolishPanel } = await import('../features/ux-polish/panel');
          this.uxPolishPanel = new UxPolishPanel(this.panelBody);
        }
        this.uxPolishPanel.focus();
        this.notify('已进入：体验增强');
      } else if (kind === 'lunar-lander') {
        if (!FEATURES.lunarLander) return;
        if (!this.lunarLanderPanel) {
          const { LunarLanderPanel } = await import('../features/lunar-lander/panel');
          this.lunarLanderPanel = new LunarLanderPanel(this.panelBody);
        }
        this.lunarLanderPanel.focus();
        this.notify('已进入：月面着陆器');
      } else if (kind === 'meteor-defense') {
        if (!FEATURES.meteorDefense) return;
        if (!this.meteorDefensePanel) {
          const { MeteorDefensePanel } = await import('../features/meteor-defense/panel');
          this.meteorDefensePanel = new MeteorDefensePanel(this.panelBody);
        }
        this.meteorDefensePanel.focus();
        this.notify('已进入：陨石拦截');
      } else if (kind === 'stellar-quiz') {
        if (!FEATURES.stellarQuiz) return;
        if (!this.stellarQuizPanel) {
          const { StellarQuizPanel } = await import('../features/stellar-quiz/panel');
          this.stellarQuizPanel = new StellarQuizPanel(this.panelBody);
        }
        this.stellarQuizPanel.focus();
        this.notify('已进入：恒星光谱速配');
      } else if (kind === 'game-hub') {
        if (!FEATURES.gameHub) return;
        if (!this.gameHubPanel) {
          const { GameHubPanel } = await import('../features/game-hub/panel');
          this.gameHubPanel = new GameHubPanel(this.panelBody);
        }
        // 每次进入都刷新成绩墙，确保看到刚打出的新纪录
        this.gameHubPanel.refresh();
        this.gameHubPanel.focus();
        this.notify('已进入：星际游戏厅');
      } else if (kind === 'warp-runner') {
        if (!FEATURES.warpRunner) return;
        if (!this.warpRunnerPanel) {
          const { WarpRunnerPanel } = await import('../features/warp-runner/panel');
          this.warpRunnerPanel = new WarpRunnerPanel(this.panelBody);
        }
        this.warpRunnerPanel.focus();
        this.notify('已进入：曲速穿行');
      } else if (kind === 'docking') {
        if (!FEATURES.docking) return;
        if (!this.dockingPanel) {
          const { DockingPanel } = await import('../features/docking/panel');
          this.dockingPanel = new DockingPanel(this.panelBody);
        }
        this.dockingPanel.focus();
        this.notify('已进入：轨道对接');
      } else {
        if (!FEATURES.rogueVoyage) return;
        if (!this.rogueVoyagePanel) {
          const { RogueVoyagePanel } = await import('../features/rogue-voyage/panel');
          this.rogueVoyagePanel = new RogueVoyagePanel(this.panelBody);
        }
        this.rogueVoyagePanel.focus();
        this.notify('已进入：深空远征');
      }
      // 统一给可玩面板挂「⛶ 大屏」按钮（带 canvas 或内容面板）
      const stageTargets: Array<[string, HTMLElement | null, string]> = [
        ['slingshot', this.slingshotPanel?.root ?? null, '引力弹弓挑战'],
        ['scale-ruler', this.scaleRulerPanel?.root ?? null, '宇宙尺度尺'],
        ['constellation', this.constellationPanel?.root ?? null, '星座连线'],
        ['blackhole', this.blackholePanel?.root ?? null, '黑洞吞噬'],
        ['kepler', this.keplerPanel?.root ?? null, '开普勒实验室'],
        ['lagrange', this.lagrangePanel?.root ?? null, '拉格朗日点探索'],
        ['lensing', this.lensingPanel?.root ?? null, '引力透镜'],
        ['lunar-lander', this.lunarLanderPanel?.root ?? null, '月面着陆器'],
        ['meteor-defense', this.meteorDefensePanel?.root ?? null, '陨石拦截'],
        ['stellar-quiz', this.stellarQuizPanel?.root ?? null, '光谱速配'],
        ['warp-runner', this.warpRunnerPanel?.root ?? null, '曲速穿行'],
        ['docking', this.dockingPanel?.root ?? null, '轨道对接'],
        ['rogue-voyage', this.rogueVoyagePanel?.root ?? null, '深空远征'],
        ['game-hub', this.gameHubPanel?.root ?? null, '星际游戏厅'],
      ];
      for (const [targetKind, root, title] of stageTargets) {
        if (targetKind === kind && root) attachStageButton(root, title);
      }
    } catch {
      this.notify(`${kind} 加载失败`);
    }
  }

  /** 分析工作室联动：从初始条件重放至指定模拟时间（有上限，避免卡死）。 */
  private seekToTime(time: number): void {
    if (!Number.isFinite(time) || time < 0) { this.toast('跳转时间无效', 'warn'); return; }
    const cfg = this.currentConfig();
    const steps = Math.min(20_000, Math.round(time / Math.max(cfg.physics.dt, 1e-9)));
    this.setPlaying(false);
    void this.rebuild(false).then(() => {
      if (steps > 0) {
        this.client.advance(steps);
        this.toast(`已按初始条件重放至 t≈${time.toFixed(2)}（${steps} 步）`, 'ok');
      }
    });
  }

  /** 平台级模块入口：惰性加载对应工作区浮层。 */
  private async openPlatformModule(
    kind: 'workspace' | 'batch' | 'analytics' | 'collab2' | 'gallery' | 'plugins' | 'workbench',
  ): Promise<void> {
    try {
      const cb = {
        getCurrentConfig: () => this.currentConfig(),
        applyConfig: (cfg: SimulationConfig, label: string) => this.applyExternalConfig(cfg, label),
        toast: (m: string, l?: 'info' | 'warn' | 'critical' | 'ok') => this.toast(m, l),
      };
      if (kind === 'workspace') {
        if (!this.workspacePanel) {
          const { WorkspacePanel } = await import('./workspace-panel');
          this.workspacePanel = new WorkspacePanel(cb);
        }
        this.workspacePanel.show();
        this.workspacePanel.noteConfigChange(this.currentConfig());
        this.notify('已进入：科研工作区');
      } else if (kind === 'batch') {
        if (!this.batchPanel) {
          const { BatchPanel } = await import('./batch-panel');
          this.batchPanel = new BatchPanel(cb);
        }
        this.batchPanel.show();
        this.notify('已进入：批量实验');
      } else if (kind === 'analytics') {
        if (!this.analyticsPanel) {
          const { AnalyticsPanel } = await import('./analytics-panel');
          this.analyticsPanel = new AnalyticsPanel({
            getMetrics: () => this.panel.metricsPanel.getSamples(),
            getEvents: () => this.panel.recentEvents(),
            getSnapshot: () => this.snapshot,
            getBatchResults: () => this.batchPanel?.getResults() ?? [],
            seekTime: (t) => this.seekToTime(t),
            toast: cb.toast,
          });
        } else this.analyticsPanel.importCurrent();
        this.analyticsPanel.show();
        this.notify('已进入：分析工作室');
      } else if (kind === 'collab2') {
        if (!this.collab2Panel) {
          const { Collab2Panel } = await import('./collab2-panel');
          this.collab2Panel = new Collab2Panel({
            getConfig: () => this.currentConfig(),
            applyConfig: (cfg) => {
              const check = validateConfig(cfg);
              if (check.ok && check.config) this.acceptConfig(check, '协作 2.0 权威同步');
              else this.toast(`协作配置校验失败：${check.errors[0] ?? '格式无效'}`, 'critical');
            },
            applyRun: (run) => {
              this.setSpeed(run.speed);
              this.setPlaying(run.playing);
            },
            localStateHash: () => hashObject({
              config: this.currentConfig(),
              run: { playing: this.playing, speed: this.speed, step: this.diagnostics?.step ?? 0 },
            }),
            captureCheckpoint: () => new Promise((resolve, reject) => {
              if (this.pendingCheckpointExport || !this.client.requestCheckpoint()) {
                reject(new Error('物理内核忙碌，无法获取权威检查点'));
                return;
              }
              this.pendingCheckpointExport = (raw) => {
                const text = JSON.stringify(raw ?? {});
                void hashObject(text).then((stateHash) => resolve({
                  step: this.diagnostics?.step ?? 0,
                  simTime: this.diagnostics?.time ?? 0,
                  stateHash,
                  data: text,
                  summary: { bytes: text.length },
                }));
              };
            }),
            restoreCheckpoint: (cp) => {
              if (typeof cp.data === 'string') this.importCheckpoint(cp.data);
              else this.toast('权威检查点未包含可恢复数据（体积过大），请等待快照同步', 'warn');
            },
            seekTime: (t) => this.seekToTime(t),
            toast: cb.toast,
          });
        }
        this.collab2Panel.show();
        this.notify('已进入：多人协作 2.0');
      } else if (kind === 'gallery') {
        if (!this.galleryPanel) {
          const { GalleryPanel } = await import('./gallery-panel');
          this.galleryPanel = new GalleryPanel({
            getConfig: () => this.currentConfig(),
            applyConfig: (cfg, label) => {
              const check = validateConfig(cfg);
              if (check.ok && check.config) this.acceptConfig(check, label);
              else this.toast(`社区场景配置校验失败：${check.errors[0] ?? '格式无效'}`, 'critical');
            },
            getRunSummary: () => ({
              runs: 1,
              lastResultHash: null,
              lastStatus: null,
              lastDurationMs: null,
              lastStep: this.diagnostics?.step ?? null,
              lastEnergyDrift: this.diagnostics?.energyDrift ?? null,
            }),
            toast: cb.toast,
          });
        }
        this.galleryPanel.show();
        this.notify('已进入：社区画廊');
      } else if (kind === 'plugins') {
        if (!this.pluginsPanel) {
          const { PluginsPanel } = await import('./plugins-panel');
          this.pluginsPanel = new PluginsPanel({
            getProject: () => this.workspacePanel?.getCurrentProject() ?? null,
            getScene: () => this.currentConfig(),
            getRunState: () => ({ playing: this.playing, speed: this.speed, diagnostics: this.diagnostics }),
            getSelectedBody: () => null,
            onNotify: (message, level) => this.toast(`[插件] ${message}`, level === 'error' ? 'critical' : level),
            onKernelChange: (config) => this.client.setPluginKernel(config?.force ?? null, config?.integrator ?? null),
          });
          this.pluginsPanel.manager.dispatchEvent('module:plugins', { opened: true });
        }
        this.pluginsPanel.show();
        this.notify('已进入：插件 SDK');
      } else if (kind === 'workbench') {
        if (!this.workbenchPanel) {
          const [{ WorkbenchPanel }, { DbServiceClient }] = await Promise.all([
            import('./workbench-panel'), import('../db/client'),
          ]);
          this.workbenchPanel = new WorkbenchPanel({ remote: new DbServiceClient() });
          await this.workbenchPanel.init();
        }
        this.workbenchPanel.show();
        this.notify('已进入：桌面工作台');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.toast(`模块 ${kind} 加载失败：${msg}`, 'critical');
    }
  }

  /** 模块页选中后：进入主界面并定位到对应模块。 */
  private enterModule(module: LaunchModule): void {
    this.applyModule(module);
    this.startTutorialAfterEntry();
  }

  /** 展开目标 section 并滚动定位；动作型模块执行对应操作。 */
  private applyModule(module: LaunchModule): void {
    this.syncQuickSelect(module.id);
    if (module.action === 'presentation') {
      togglePresentation();
      return;
    }
    // 平台级 7 大功能（惰性加载，不干扰原有 27 张模块卡）
    if (module.action === 'workspace' || module.action === 'batch' || module.action === 'analytics'
      || module.action === 'collab2' || module.action === 'gallery' || module.action === 'plugins'
      || module.action === 'workbench') {
      void this.openPlatformModule(module.action);
      return;
    }
    // 原创趣味功能（可单独回滚，惰性加载）
    if (module.action === 'slingshot' || module.action === 'scale-ruler'
      || module.action === 'constellation' || module.action === 'blackhole'
      || module.action === 'kepler' || module.action === 'lagrange' || module.action === 'lensing'
      || module.action === 'ux-polish' || module.action === 'lunar-lander'
      || module.action === 'meteor-defense' || module.action === 'stellar-quiz'
      || module.action === 'game-hub' || module.action === 'warp-runner'
      || module.action === 'docking' || module.action === 'rogue-voyage') {
      void this.openFeature(module.action);
      return;
    }
    if (module.section) {
      const sec = document.getElementById(module.section);
      if (sec) {
        sec.dataset.collapsed = 'false';
        sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
    if (module.action === 'special') {
      window.setTimeout(() => {
        document.getElementById('evo-special-chips')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    } else if (module.action === 'collab') {
      window.setTimeout(() => {
        document.getElementById('collab-join')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 120);
    }
    this.notify(`已进入：${module.name}`);
  }

  /** 模块页关闭后再启动教程，避免两个弹窗叠加。 */
  private startTutorialAfterEntry(): void {
    if (Tutorial.shouldAutoStart()) {
      window.setTimeout(() => { this.tutorial.start(); this.sound.play('tutorial'); }, 600);
    }
  }

  private onAuthChanged(auth: AuthClient): void {
    // 先移除旧面板（幂等）
    this.devBadge?.remove();
    if (!auth.isDeveloper) {
      // 登出后回到访客身份：恢复协作门禁与场景库隔离
      this.welcomeMode = 'guest';
      setSceneOwner(null);
      this.collabPanel.setGuestBlocked(true);
      this.notify('已登出开发者账户');
      return;
    }
    // 开发者登录：解除协作门禁，切入其个人场景库
    this.welcomeMode = 'developer';
    setSceneOwner(auth.current?.name ?? null);
    this.collabPanel.setGuestBlocked(false);
    if (auth.current?.name) this.collabPanel.setLoginName(auth.current.name);
    const dev = el('section', 'section');
    dev.id = 'dev-section';
    dev.innerHTML = '';
    const head = el('button', 'section-head');
    head.type = 'button';
    head.append(el('span', 'section-title', '⚙ 开发者控制台'), el('span', 'section-caret', '▾'));
    const body = el('div', 'section-body');
    head.addEventListener('click', () => {
      dev.dataset.collapsed = dev.dataset.collapsed === 'true' ? 'false' : 'true';
    });
    const info = el('div', 'field-hint', `账户：${auth.current?.name} · 角色：${auth.current?.role} · 会话至 ${new Date(auth.current?.expiresAt ?? 0).toLocaleTimeString()}`);
    const unlock = el('button', 'chip chip--apply', '解除采样上限（sampling=never）');
    unlock.type = 'button';
    unlock.id = 'dev-unlock-sampling';
    unlock.addEventListener('click', () => {
      this.panel.state.physics.sampling = 'never';
      this.client.setPhysics(this.panel.state.physics);
      this.toast('开发者：已解除采样上限（内存风险自负）', 'warn');
    });
    const strict = el('button', 'chip', '恢复 auto 采样');
    strict.type = 'button';
    strict.addEventListener('click', () => {
      this.panel.state.physics.sampling = 'auto';
      this.client.setPhysics(this.panel.state.physics);
      this.toast('已恢复 auto 采样');
    });
    body.append(info, unlock, strict);
    dev.append(head, body);
    this.panel.root.append(dev);
    this.devBadge = dev;
    this.notify(`开发者 ${auth.current?.name} 已登录，额外控制权已解锁`);
  }

  private applySingleStar(mass: number, metallicity = 0.014, spectralType?: string): void {
    this.activeSpecialStarId = null;
    clearAllColorOverrides();
    delete document.body.dataset.starColor;
    const m = Number.isFinite(mass) ? Math.min(60, Math.max(0.1, mass)) : 1;
    const z = Number.isFinite(metallicity) ? Math.min(1, Math.max(0.0001, metallicity)) : 0.014;
    const cfg = singleStarConfig(m, spectralType);
    cfg.stellar = { ...cfg.stellar!, metallicity: z };
    this.applyExternalConfig(cfg, `单体演化 ${m.toFixed(2)} M☉ ${spectralType ?? 'auto'} Z=${z.toFixed(4)}`);
    // 强制切到恒星光谱配色：演化时颜色/大小才会随 starTypes 变化
    this.panel.state.view.colorMode = 'stellar';
    this.panel.syncColorMode();
    this.client.setView(this.panel.state.view);
    this.panel.timeline.setMass(m, z, spectralType);
    this.toast(`单体演化：${m.toFixed(2)} M☉ ${spectralType ? `(${spectralType} 型)` : ''} · Z=${z.toFixed(4)} 已载入`, 'ok');
  }

  private undo(): void {
    const item = this.history.undo(this.currentConfig());
    if (!item) { this.notify('没有可撤销的操作'); return; }
    this.acceptConfig({ ok: true, config: item.config, errors: [], warnings: [] }, '撤销');
    this.notify(`已撤销：${item.label}`);
  }

  private redo(): void {
    const item = this.history.redo(this.currentConfig());
    if (!item) { this.notify('没有可重做的操作'); return; }
    this.acceptConfig({ ok: true, config: item.config, errors: [], warnings: [] }, '重做');
    this.notify(`已重做：${item.label}`);
  }

  private async shareLink(): Promise<void> {
    try {
      const url = await makeShareUrl(this.currentConfig());
      await navigator.clipboard.writeText(url);
      this.toast('分享链接已复制到剪贴板', 'ok');
    } catch (err) {
      this.toast(`复制失败：${err instanceof Error ? err.message : String(err)}`, 'critical');
    }
  }

  private exportPng(): void {
    const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
    if (!canvas) return;
    canvas.toBlob((blob) => {
      if (!blob) { this.toast('PNG 导出失败', 'critical'); return; }
      void blob.arrayBuffer().then((buf) => {
        downloadBlob(`nbody-${Date.now()}.png`, new Uint8Array(buf), 'image/png');
        this.toast('已导出 PNG 快照', 'ok');
      });
    }, 'image/png');
  }

  private exportTrailCsv(): void {
    const cfg = this.currentConfig();
    const bodies = cfg.bodies ?? [];
    const indices = bodies.slice(0, 64).map((_, i) => i);
    if (!indices.length || !this.client.requestTrail(indices)) {
      this.toast('没有可导出的轨迹（请先载入逐体配置）', 'warn');
    }
  }

  private downloadTrailCsv(t: { filled: number; points: number; indices: number[]; data: Float32Array }): void {
    const lines = ['body_id,point_index,t,x,y,z'];
    const dt = this.panel.state.physics.dt;
    for (let b = 0; b < t.indices.length; b++) {
      for (let k = 0; k < t.filled; k++) {
        const o = (b * t.filled + k) * 3;
        lines.push(`${t.indices[b]},${k},${(k * dt).toFixed(6)},${t.data[o].toFixed(6)},${t.data[o + 1].toFixed(6)},${t.data[o + 2].toFixed(6)}`);
      }
    }
    downloadBlob(`nbody-trail-${Date.now()}.csv`, lines.join('\n'));
    this.toast(`已导出 ${t.filled * t.indices.length} 行轨迹`, 'ok');
  }

  private replay(direction: -1 | 1): void {
    if (!this.replayActive && direction < 0) {
      // 首次回放：把当前帧作为起点
      if (this.snapshot) {
        this.replayFrames.push({
          vertex: Float32Array.from(this.snapshot.vertex.subarray(0, this.snapshot.count * 5)),
          count: this.snapshot.count,
          step: this.diagnostics?.step ?? 0,
        });
      }
    }
    if (!this.replayFrames.length) { this.notify('暂无可回放的帧'); return; }
    this.replayActive = true;
    this.setPlaying(false);
    if (this.replayIndex < 0) this.replayIndex = this.replayFrames.length - 1;
    this.replayIndex = Math.max(0, Math.min(this.replayFrames.length - 1, this.replayIndex + direction));
    const frame = this.replayFrames[this.replayIndex];
    const snap = this.snapshot;
    if (snap && frame) {
      snap.vertex.set(frame.vertex.subarray(0, frame.count * 5));
      // 注意：真实物理状态未回滚，仅回放视图数据
    }
    this.notify(`回放 ${this.replayIndex + 1}/${this.replayFrames.length}（仅视图，物理未回滚）`);
  }

  // ------------------------------------------------------------ JSON 配置

  private acceptConfig(result: ValidationResult, source: string): boolean {
    if (!result.ok || !result.config) {
      this.panel.setConfigStatus(`导入失败：${result.errors.slice(0, 4).join('；')}`);
      this.toast(`JSON 配置无效：${result.errors[0] ?? '未知错误'}`, 'critical', 8000);
      return false;
    }
    const cfg = result.config;
    this.lastConfig = cfg;
    this.bodiesOverride = cfg.bodies ?? null;
    this.panel.applyConfigToState(cfg);
    this.panel.setConfigStatus(
      `已导入 ${source}：${cfg.dimensions}D · ${this.bodiesOverride ? `${this.bodiesOverride.length} 个显式天体` : '程序化初始条件'}${result.warnings.length ? ` · 警告 ${result.warnings[0]}` : ''}`,
    );
    this.workspacePanel?.noteConfigChange(cfg);
    void this.rebuild(true);
    this.publishConfig();
    return true;
  }

  private importText(text: string): void {
    const check = guardConfigText(text);
    if (!check.ok) {
      this.panel.setConfigStatus(check.reason!);
      this.toast(check.reason!, 'critical');
      return;
    }
    this.acceptConfig(parseConfigText(text), '文本配置');
  }

  private async importFile(file: File): Promise<void> {
    const check = guardImportFile(file.size);
    if (!check.ok) {
      this.panel.setConfigStatus(check.reason!);
      this.toast(check.reason!, 'critical');
      return;
    }
    try {
      let data: Uint8Array = new Uint8Array(await file.arrayBuffer());
      if (file.name.endsWith('.gz') || data[0] === 0x1f) data = await gunzip(data);
      const text = new TextDecoder().decode(data);
      const bodies: BodyConfig[] = [];
      const parsed = await parseConfigFile(
        new Blob([text]),
        (body) => bodies.push(body),
      );
      const result = parsed.result;
      if (result.ok && result.config) {
        result.config.bodies = bodies.length ? bodies : undefined;
        if (parsed.errors.length) result.warnings.push(...parsed.errors.slice(0, 5));
      }
      this.acceptConfig(result, file.name);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.panel.setConfigStatus(`文件读取失败：${message}`);
      this.toast(`文件读取失败：${message}`, 'critical');
    }
  }

  /** fun(500)：导出可续算检查点（含演化相位与物理时刻）。 */
  private exportCheckpoint(): void {
    const finish = (raw: unknown): void => {
      const text = JSON.stringify(raw, null, 2);
      downloadBlob('nbody-checkpoint.json', text);
      this.panel.setConfigStatus(`已导出物理状态检查点：${(text.length / 1024).toFixed(1)} KB，含演化相位与物理时刻。`);
      this.toast('已导出物理状态检查点', 'ok');
    };
    if (this.pendingCheckpointExport || !this.client.requestCheckpoint()) {
      this.toast('物理内核忙碌，请稍后重试', 'warn');
      return;
    }
    this.pendingCheckpointExport = finish;
  }

  /** fun(500)：从检查点文本恢复。相位类型已纳入配置校验白名单。 */
  private importCheckpoint(text: string): void {
    const parsed = parseCheckpoint(text);
    if (!parsed.ok || !parsed.checkpoint) {
      const msg = parsed.errors[0] ?? '检查点格式无效';
      this.panel.setConfigStatus(`检查点导入失败：${msg}`);
      this.toast(msg, 'critical');
      return;
    }
    const cp = parsed.checkpoint;
    // 用 checkpoint 的运行时字段覆盖 config.bodies 的 star（相位/年龄由此恢复）
    const bodies = cp.bodies.map((b: CheckpointBody, i: number) => ({
      ...(cp.config.bodies?.[i] ?? {}),
      x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz,
      mass: b.mass,
      ...(b.explicitRadius ? { radius: b.radius } : {}),
      star: {
        type: b.starType as never,
        age: Math.max(0, cp.simTime - b.birthMyr),
      },
    }));
    const result = this.acceptConfig(
      { ok: true, config: { ...cp.config, bodies } as never, errors: [], warnings: [] },
      `物理检查点（${cp.step.toLocaleString('en-US')} 步）`,
    );
    if (result) {
      this.panel.setConfigStatus(
        `已从检查点恢复：物理时刻 ${cp.simTime.toFixed(2)}、${cp.step.toLocaleString('en-US')} 步。注意物理时刻由年龄近似恢复，精确续算请使用 restoreCheckpoint API。`,
      );
    }
  }

  private exportConfig(mode: 'json' | 'gz' | 'params'): void {
    try {
      const base =
        this.lastConfig ??
        configFromParams(
          this.panel.state.physics,
          this.panel.state.init,
          this.panel.state.view,
          { playing: this.playing, speed: this.speed },
        );
      const cfg: SimulationConfig = {
        ...base,
        schema: 'nbody-studio/v2',
        version: 2,
        dimensions: this.panel.state.physics.dimensions,
        physics: { ...this.panel.state.physics },
        init: { ...this.panel.state.init },
        view: { ...this.panel.state.view },
        run: { playing: this.playing, speed: this.speed },
        meta: { ...base.meta, createdAt: new Date().toISOString() },
      };

      if (mode === 'params') {
        delete cfg.bodies;
        this.panel.setConfigText(configToJSON(cfg));
        this.panel.setConfigStatus('已生成仅参数配置（不含天体列表），可在文本框中查看/复制。');
        return;
      }

      // 完整导出：请求 Worker 返回当前世界全部天体（初始或当前状态）
      const finish = (bodies: BodyConfig[]): void => {
        cfg.bodies = bodies;
        const full = configToJSON(cfg);
        if (mode === 'gz') {
          void gzip(new TextEncoder().encode(full)).then((packed) => {
            downloadBlob('nbody-config.json.gz', packed, 'application/gzip');
            this.panel.setConfigStatus(`已导出完整逐体 gzip 配置：${bodies.length.toLocaleString('en-US')} 体，${(packed.length / 1024 / 1024).toFixed(2)} MB。`);
          });
        } else {
          downloadBlob('nbody-config.json', full);
          this.panel.setConfigStatus(`已导出完整逐体 JSON：${bodies.length.toLocaleString('en-US')} 体，${(full.length / 1024 / 1024).toFixed(2)} MB。`);
        }
      };

      if (this.bodiesOverride) {
        finish(this.bodiesOverride);
      } else {
        this.pendingBodiesExport = finish;
        if (!this.client.requestBodies()) {
          this.panel.setConfigStatus('正在等待物理内核空闲以导出逐体数据…');
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.toast(`导出失败：${message}`, 'critical');
    }
  }

  /** 供后续 UI 调用：展开当前生成器场景为逐体配置。 */
  async expandBodiesToConfig(): Promise<BodyConfig[] | null> {
    // Worker 不持有 DOM 引用，这里通过一次性请求取得逐体数据（扩展点）
    void this;
    return this.bodiesOverride ?? null;
  }

  private showFatal(message: string): void {
    this.boot.classList.remove('hidden');
    this.boot.replaceChildren();
    const title = document.createElement('div');
    title.textContent = '无法启动模拟内核';
    const detail = document.createElement('div');
    detail.className = 'boot-error';
    detail.textContent = message;
    this.boot.append(title, detail);
  }

  private toast(message: string, level: 'info' | 'warn' | 'critical' | 'ok' = 'info', ttl = 4200): void {
    if (level === 'ok') this.sound.play('success');
    else if (level === 'critical') this.sound.play('error');
    const host = document.getElementById('toast-host');
    if (!host) return;
    const node = document.createElement('div');
    node.className = 'toast';
    node.dataset.level = level;
    node.textContent = message;
    host.append(node);
    window.setTimeout(() => {
      node.style.transition = 'opacity 0.3s ease, transform 0.3s ease';
      node.style.opacity = '0';
      node.style.transform = 'translateY(6px)';
      window.setTimeout(() => node.remove(), 320);
    }, ttl);
    while (host.childElementCount > 3) host.firstElementChild?.remove();
  }

  /** 五、可嵌入实验：暴露受控命令接口，iframe 宿主不能绕过权限直接操作核心对象。 */
  embedBridge(): EmbedAppBridge {
    return {
      play: () => this.setPlaying(true),
      pause: () => this.setPlaying(false),
      reset: () => { this.setPlaying(false); void this.rebuild(true); },
      seek: (time: number) => this.seekToTime(time),
      setSpeed: (speed: number) => this.setSpeed(speed),
      loadScene: (config: unknown) => {
        const check = validateConfig(config);
        if (!check.ok || !check.config) return false;
        return this.acceptConfig(check, '可嵌入实验场景');
      },
      currentTime: () => this.diagnostics?.time ?? 0,
      onProgress: (listener) => {
        this.onEmbedProgress = listener;
      },
    };
  }

  attachEmbedHost(host: import('../embed/host').EmbedHost): void {
    this.embedHost = host;
  }

  start(): void {
    const frame = (): void => {
      const now = performance.now();
      this.lastTime = Math.min(0.1, (now - this.lastTime) / 1000) || now;

      if (this.playing && this.snapshot && !this.client.isBusy) {
        this.stepAccumulator += this.speed;
        const steps = Math.min(8, Math.floor(this.stepAccumulator));
        if (steps > 0) {
          this.stepAccumulator -= steps;
          this.client.advance(steps);
        }
      } else if (!this.playing || this.client.isBusy) {
        this.stepAccumulator = Math.min(this.stepAccumulator, 1);
      }

      if (this.snapshot) {
        // F5：按步采集视图帧（限 300）
        if (!this.replayActive && this.diagnostics && this.replayFrames.length < 300) {
          const last = this.replayFrames.at(-1);
          if (!last || last.step !== this.diagnostics.step) {
            this.replayFrames.push({
              vertex: Float32Array.from(this.snapshot.vertex.subarray(0, this.snapshot.count * 5)),
              count: this.snapshot.count,
              step: this.diagnostics.step,
            });
          }
        }
        // A3：跟随目标（仅视图）
        if (this.camera.followTarget !== null) {
          const o = Math.min(this.camera.followTarget, this.snapshot.count - 1) * 5;
          if (o >= 0) {
            const px = this.snapshot.vertex[o];
            const py = this.snapshot.vertex[o + 1];
            const pz = this.snapshot.vertex[o + 2];
            if (this.camera.dimensions === 3) {
              this.camera.targetX = px; this.camera.targetY = py; this.camera.targetZ = pz;
            } else {
              this.camera.cx = px; this.camera.cy = py;
            }
          }
        }
        // 并合音效：只在 merged 增长时触发一次
        if (this.diagnostics && this.diagnostics.merged > this.lastMerged) {
          this.lastMerged = this.diagnostics.merged;
          this.sound.play('merge');
        }
        // C3：质心参考系（仅视图）
        if (this.camera.comReference && this.diagnostics) {
          if (this.camera.dimensions === 3) {
            this.camera.targetX = this.diagnostics.comX;
            this.camera.targetY = this.diagnostics.comY;
            this.camera.targetZ = this.diagnostics.comZ;
          } else {
            this.camera.cx = this.diagnostics.comX;
            this.camera.cy = this.diagnostics.comY;
          }
        }
        // 假想星：按自己的相位色覆盖渲染 LUT（改色不改物理类型/状态机）
        if (this.activeSpecialStarId && this.snapshot?.starTypes && this.snapshot.count > 0) {
          const code = this.snapshot.starTypes[0];
          const phaseColor = this.panel.timeline.currentPhaseColor;
          setColorOverride(code, phaseColor);
          // 暴露当前渲染色，便于 UI 状态检查与浏览器验收
          document.body.dataset.starColor = phaseColor;
        }
        this.renderer.render(this.snapshot, this.camera, this.panel.state.view);
        // 避免每帧构造完整配置：标签层只需要 stellar，直接取缓存
        this.bodyLabels?.render(this.snapshot, this.camera, this.lastConfig?.stellar, window.devicePixelRatio || 1);
        this.fieldOverlay.resize(this.renderer.cssWidth || window.innerWidth, this.renderer.cssHeight || window.innerHeight);
        if (this.fieldOverlay.active && !this.client.isBusy && this.diagnostics && this.diagnostics.step % 20 === 0) {
          this.client.requestField();
        }
        if (this.diagnostics) {
          this.hud.update(this.diagnostics, this.snapshot, this.diagnostics.stepMs, this.currentConfig().stellar, this.playing, this.speed);
          const stellarCfg = this.currentConfig().stellar;
          if (stellarCfg) {
            this.panel.updateStellarClock(this.diagnostics.physTimeMyr);
          }
        }
        if (this.snapshot.simulated <= 10) this.panel.fewBodyPanel.update(this.snapshot, this.diagnostics);
      } else {
        this.renderer.render(emptySnapshot(), this.camera, this.panel.state.view);
        this.bodyLabels?.render(emptySnapshot(), this.camera, undefined, window.devicePixelRatio || 1);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
}

function emptySnapshot(): Snapshot {
  return {
    count: 0,
    requested: 0,
    simulated: 0,
    weight: 1,
    dimensions: 2,
    vertex: new Float32Array(5),
    velocities: null,
    starTypes: null,
    flashes: null,
    step: 0,
    scalarMin: 0,
    scalarMax: 1,
    bounds: [-1, -1, 1, 1],
    bounds3: [-1, -1, -1, 1, 1, 1],
    trajectories: null,
    trajectoryCount: 0,
    trajectoryPoints: 0,
    trajectoryHead: 0,
    trajectoryFilled: 0,
  };
}

export async function boot(): Promise<void> {
  const canvas = document.getElementById('stage') as HTMLCanvasElement | null;
  const bootNode = document.getElementById('boot') as HTMLElement | null;
  if (!canvas) throw new Error('缺少画布节点 #stage');
  try {
    const app = new App(canvas);
    app.start();
    const query = new URLSearchParams(location.search);
    if (query.get('embed') === '1') {
      const params = parseEmbedParams(query);
      const whitelist = (query.get('origins') ?? location.origin).split(',').map((s) => s.trim()).filter(Boolean);
      document.body.dataset.embed = '1';
      document.body.dataset.embedTheme = params.theme;
      document.body.dataset.embedLocale = params.locale;
      if (params.hideUI) document.body.classList.add('embed-hide-ui');
      if (params.hidePanel) document.body.classList.add('embed-hide-panel');
      if (params.readonly) document.body.classList.add('embed-readonly');
      const bridge = app.embedBridge();
      const host = startEmbedMode(params, whitelist, bridge);
      app.attachEmbedHost(host);
      if (params.autoplay) bridge.play();
      if (params.startAt > 0) bridge.seek(params.startAt);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (bootNode) {
      bootNode.classList.remove('hidden');
      bootNode.replaceChildren();
      const title = document.createElement('div');
      title.textContent = '初始化失败';
      const detail = document.createElement('div');
      detail.className = 'boot-error';
      detail.textContent = message;
      bootNode.append(title, detail);
    }
    console.error(err);
  }
}
