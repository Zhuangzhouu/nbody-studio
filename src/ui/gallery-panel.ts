/**
 * 五、场景发布、社区画廊与可嵌入实验 UI。
 * 支持本地离线画廊与本地 REST 服务两种模式；默认不上传用户项目，仅显式发布。
 */

import { downloadBlob } from '../core/config/serialize';
import { EmbedController } from '../embed/client';
import { GalleryApiClient, defaultGalleryApiUrl } from '../gallery/client';
import {
  GalleryService, LocalStorageStorage, type GalleryStorage,
} from '../gallery/store';
import {
  SCENE_CATEGORIES, SCENE_LICENSES,
  type GalleryPage, type GalleryQuery, type GallerySort, type GalleryUser,
  type Scene, type SceneComment,
} from '../gallery/types';
import { buildEmbedQuery, parseEmbedParams } from '../gallery/validate';
import { clear, el } from './widgets';
import { createWorkbenchOverlay } from './workbench-overlay';

export interface GalleryPanelCallbacks {
  getConfig: () => unknown;
  applyConfig: (config: unknown, label: string) => void;
  getRunSummary?: () => { runs: number; lastResultHash: string | null; lastStatus: string | null; lastDurationMs: number | null; lastStep: number | null; lastEnergyDrift: number | null };
  toast: (msg: string, level?: 'info' | 'warn' | 'critical' | 'ok') => void;
}

const USER_KEY = 'nbody.gallery.user.v1';

function loadUser(): GalleryUser {
  try {
    const raw = localStorage.getItem(USER_KEY);
    if (raw) {
      const u = JSON.parse(raw) as GalleryUser;
      if (typeof u.id === 'string' && typeof u.name === 'string') return u;
    }
  } catch { /* 使用默认身份 */ }
  return { id: `u-${Math.random().toString(36).slice(2, 10)}`, name: '本地研究者', role: 'user' };
}

export class GalleryPanel {
  private overlay = createWorkbenchOverlay('wb-gallery', '社区画廊与场景发布', '发布 · 版本 · 评论收藏 · Fork · 可嵌入实验');
  private mode: 'local' | 'api' = 'local';
  private localService: GalleryService;
  private api: GalleryApiClient;
  private user: GalleryUser;
  private query: GalleryQuery = { sort: 'hot', page: 1, pageSize: 12 };
  private page: GalleryPage = { items: [], total: 0, page: 1, pageSize: 12 };
  private selected: Scene | null = null;
  private tab: 'browse' | 'publish' | 'detail' | 'embed' = 'browse';
  private embedController: EmbedController | null = null;

  private searchInput = el('input') as HTMLInputElement;
  private categoryInput = el('select') as HTMLSelectElement;
  private sortInput = el('select') as HTMLSelectElement;
  private tagInput = el('input') as HTMLInputElement;
  private authorInput = el('input') as HTMLInputElement;
  private licenseInput = el('select') as HTMLSelectElement;
  private versionInput = el('input') as HTMLInputElement;
  private tabBar = el('div', 'wb-tabs');
  private content = el('div');

  constructor(private cb: GalleryPanelCallbacks, storage?: GalleryStorage) {
    this.user = loadUser();
    this.localService = new GalleryService(storage ?? new LocalStorageStorage());
    this.api = new GalleryApiClient(defaultGalleryApiUrl(), this.user);
    this.build();
    void this.refresh();
  }

  private build(): void {
    const root = this.overlay.body;
    const bar = el('div', 'wb-section');
    bar.append(el('div', 'wb-section-title', '身份与数据源'));
    const row = el('div', 'wb-row');
    const nameInput = el('input') as HTMLInputElement;
    nameInput.value = this.user.name;
    nameInput.placeholder = '发布者名称';
    const modeSelect = el('select') as HTMLSelectElement;
    for (const [v, t] of [['local', '本地画廊（离线存储）'], ['api', '本地画廊服务（REST）']] as const) {
      const o = el('option', '', t) as HTMLOptionElement;
      o.value = v;
      modeSelect.append(o);
    }
    const saveUser = el('button', 'btn', '保存身份') as HTMLButtonElement;
    saveUser.type = 'button';
    saveUser.addEventListener('click', () => {
      this.user = { ...this.user, name: nameInput.value.trim() || '本地研究者' };
      try { localStorage.setItem(USER_KEY, JSON.stringify(this.user)); } catch { /* 忽略持久化失败 */ }
      this.api.setUser(this.user);
      this.overlay.setStatus(`当前身份：${this.user.name}`, 'ok');
    });
    modeSelect.addEventListener('change', () => {
      this.mode = modeSelect.value === 'api' ? 'api' : 'local';
      this.overlay.setStatus(this.mode === 'api' ? `已切换至本地服务 ${defaultGalleryApiUrl()}` : '已切换至本地离线画廊', 'info');
      void this.refresh();
    });
    row.append(this.field('作者', nameInput), this.field('数据源', modeSelect), saveUser);
    bar.append(row);
    root.append(bar);

    for (const [id, label] of [
      ['browse', '浏览画廊'], ['publish', '发布场景'], ['detail', '场景详情'], ['embed', '可嵌入实验'],
    ] as const) {
      const b = el('button', 'btn', label) as HTMLButtonElement;
      b.type = 'button';
      b.dataset.tab = id;
      b.addEventListener('click', () => {
        this.tab = id;
        this.render();
      });
      this.tabBar.append(b);
    }
    root.append(this.tabBar, this.content);
    this.render();
  }

  private field(label: string, input: HTMLElement): HTMLElement {
    const w = el('label', 'field');
    w.append(el('span', 'field-label', label), input);
    return w;
  }

  show(): void { this.overlay.show(); void this.refresh(); }
  hide(): void { this.overlay.hide(); this.embedController?.dispose(); this.embedController = null; }

  private async refresh(): Promise<void> {
    try {
      this.page = this.mode === 'api'
        ? await this.api.list(this.query)
        : await this.localService.list(this.query, this.user);
      this.render();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.overlay.setStatus(msg, 'error');
      this.cb.toast(`画廊加载失败：${msg}`, 'critical');
    }
  }

  private render(): void {
    for (const b of Array.from(this.tabBar.children) as HTMLButtonElement[]) {
      b.classList.toggle('wb-tab-active', b.dataset.tab === this.tab);
    }
    clear(this.content);
    if (this.tab === 'browse') this.renderBrowse();
    else if (this.tab === 'publish') this.renderPublish();
    else if (this.tab === 'detail') this.renderDetail();
    else this.renderEmbed();
  }

  private renderBrowse(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', `社区画廊（共 ${this.page.total} 个场景）`));
    const filters = el('div', 'wb-row');
    this.searchInput.type = 'text';
    this.searchInput.placeholder = '搜索标题、描述、标签、作者';
    this.searchInput.value = this.query.search ?? '';
    this.categoryInput.append(el('option', '', '全部分类') as HTMLOptionElement);
    for (const c of SCENE_CATEGORIES) {
      const o = el('option', '', c) as HTMLOptionElement;
      o.value = c;
      this.categoryInput.append(o);
    }
    this.categoryInput.value = this.query.category ?? '';
    this.sortInput.append(...(['hot', 'latest', 'most-runs', 'most-favorites'] as GallerySort[]).map((s) => {
      const o = el('option', '', ({ hot: '热门', latest: '最新', 'most-runs': '最多运行', 'most-favorites': '最多收藏' })[s]) as HTMLOptionElement;
      o.value = s;
      return o;
    }));
    this.sortInput.value = this.query.sort ?? 'hot';
    this.tagInput.type = 'text'; this.tagInput.placeholder = '标签'; this.tagInput.value = this.query.tag ?? '';
    this.authorInput.type = 'text'; this.authorInput.placeholder = '作者'; this.authorInput.value = this.query.author ?? '';
    this.licenseInput.append(el('option', '', '全部许可证') as HTMLOptionElement);
    for (const l of SCENE_LICENSES) {
      const o = el('option', '', l) as HTMLOptionElement;
      o.value = l;
      this.licenseInput.append(o);
    }
    this.licenseInput.value = this.query.license ?? '';
    this.versionInput.type = 'number'; this.versionInput.placeholder = '版本';
    this.versionInput.value = this.query.version ? String(this.query.version) : '';
    const apply = el('button', 'btn', '筛选') as HTMLButtonElement;
    apply.type = 'button';
    apply.addEventListener('click', () => {
      this.query = {
        ...this.query,
        search: this.searchInput.value.trim() || undefined,
        category: (this.categoryInput.value || undefined) as GalleryQuery['category'],
        sort: this.sortInput.value as GallerySort,
        tag: this.tagInput.value.trim() || undefined,
        author: this.authorInput.value.trim() || undefined,
        license: (this.licenseInput.value || undefined) as GalleryQuery['license'],
        version: this.versionInput.value ? Number(this.versionInput.value) : undefined,
        page: 1,
      };
      void this.refresh();
    });
    filters.append(
      this.field('搜索', this.searchInput), this.field('分类', this.categoryInput),
      this.field('排序', this.sortInput), this.field('标签', this.tagInput),
      this.field('作者', this.authorInput), this.field('许可证', this.licenseInput),
      this.field('版本', this.versionInput), apply,
    );
    box.append(filters);

    const grid = el('div', 'wb-list');
    for (const scene of this.page.items) {
      const card = el('div', 'wb-note');
      card.append(el('div', 'wb-section-title', `${scene.title} · v${scene.version}`));
      card.append(el('div', '', `${scene.category} · ${scene.license} · ${scene.authorName} · ${scene.tags.join(' / ')}`));
      card.append(el('div', '', `浏览 ${scene.views} · 运行 ${scene.runs} · Fork ${scene.forks} · 赞 ${scene.likes} · 收藏 ${scene.favorites}`));
      const actions = el('div', 'wb-row');
      const detailBtn = el('button', 'btn', '查看详情') as HTMLButtonElement;
      const copyBtn = el('button', 'btn', '复制到当前项目') as HTMLButtonElement;
      detailBtn.type = 'button'; copyBtn.type = 'button';
      detailBtn.addEventListener('click', () => {
        this.selected = scene;
        this.tab = 'detail';
        void this.loadDetail(scene.id);
      });
      copyBtn.addEventListener('click', () => {
        this.cb.applyConfig(scene.config, `社区场景：${scene.title} v${scene.version}`);
        this.cb.toast(`已复制 ${scene.title} 到当前项目`, 'ok');
      });
      actions.append(detailBtn, copyBtn);
      card.append(actions);
      grid.append(card);
    }
    if (!this.page.items.length) grid.append(el('div', 'wb-note', '暂无符合条件的场景。可在“发布场景”中发布第一个场景。'));
    box.append(grid);

    const pager = el('div', 'wb-row');
    const prev = el('button', 'btn', '上一页') as HTMLButtonElement;
    const next = el('button', 'btn', '下一页') as HTMLButtonElement;
    prev.type = 'button'; next.type = 'button';
    prev.disabled = this.page.page <= 1;
    next.disabled = this.page.page * this.page.pageSize >= this.page.total;
    prev.addEventListener('click', () => { this.query.page = Math.max(1, (this.query.page ?? 1) - 1); void this.refresh(); });
    next.addEventListener('click', () => { this.query.page = (this.query.page ?? 1) + 1; void this.refresh(); });
    pager.append(prev, el('span', 'wb-note', `第 ${this.page.page} / ${Math.max(1, Math.ceil(this.page.total / this.page.pageSize))} 页`), next);
    box.append(pager);
    this.content.append(box);
  }

  private renderPublish(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', '发布当前场景'));
    const title = el('input') as HTMLInputElement; title.placeholder = '场景标题';
    const desc = el('textarea') as HTMLTextAreaElement; desc.placeholder = '场景描述'; desc.rows = 3;
    const tags = el('input') as HTMLInputElement; tags.placeholder = '标签，逗号分隔（最多 10 个）';
    const category = el('select') as HTMLSelectElement;
    for (const c of SCENE_CATEGORIES) {
      const o = el('option', '', c) as HTMLOptionElement;
      o.value = c;
      category.append(o);
    }
    const license = el('select') as HTMLSelectElement;
    for (const l of SCENE_LICENSES) {
      const o = el('option', '', l) as HTMLOptionElement;
      o.value = l;
      license.append(o);
    }
    license.value = 'CC-BY-4.0';
    const changelog = el('input') as HTMLInputElement; changelog.placeholder = '版本说明 / 更新日志';
    const submit = el('button', 'btn', '发布场景') as HTMLButtonElement;
    submit.type = 'button';
    submit.addEventListener('click', () => void this.doPublish({
      title: title.value, description: desc.value, tags: tags.value.split(',').map((s) => s.trim()).filter(Boolean),
      category: category.value as Scene['category'], license: license.value as Scene['license'], changelog: changelog.value,
    }));
    box.append(
      this.field('标题', title), this.field('描述', desc), this.field('标签', tags),
      this.field('分类', category), this.field('许可证', license), this.field('更新日志', changelog),
      el('div', 'wb-note', `发布者：${this.user.name} · 仅提交当前场景配置，不含本地项目附件。`),
      submit,
    );
    this.content.append(box);
  }

  private async doPublish(form: {
    title: string; description: string; tags: string[]; category: Scene['category'];
    license: Scene['license']; changelog: string;
  }): Promise<void> {
    const input = {
      ...form, authorId: this.user.id, authorName: this.user.name,
      config: this.cb.getConfig(), runSummary: this.cb.getRunSummary?.(),
    };
    try {
      const scene = this.mode === 'api' ? await this.api.publish(input)
        : await this.localService.publish(input, this.user);
      this.selected = scene;
      this.overlay.setStatus(`已发布 ${scene.title}（${scene.moderation === 'pending' ? '待审核' : '公开'}）`, 'ok');
      this.tab = 'detail';
      await this.loadDetail(scene.id);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.overlay.setStatus(msg, 'error');
      this.cb.toast(`发布失败：${msg}`, 'critical');
    }
  }

  private async loadDetail(id: string): Promise<void> {
    try {
      const scene = this.mode === 'api' ? (await this.api.getScene(id)).scene : await this.localService.getScene(id, this.user);
      this.selected = scene;
    } catch (err) {
      this.overlay.setStatus(err instanceof Error ? err.message : String(err), 'error');
      this.selected = null;
    }
    this.render();
  }

  private async detailComments(id: string): Promise<SceneComment[]> {
    try {
      return this.mode === 'api' ? (await this.api.getScene(id)).comments : await this.localService.commentsOf(id);
    } catch { return []; }
  }

  private renderDetail(): void {
    const box = el('div', 'wb-section');
    const s = this.selected;
    if (!s) {
      box.append(el('div', 'wb-note', '请先在画廊中选择一个场景。'));
      this.content.append(box);
      return;
    }
    box.append(el('div', 'wb-section-title', `${s.title} · v${s.version} · ${s.category} · ${s.license}`));
    box.append(el('div', 'wb-note', `${s.description}\n作者：${s.authorName} · 标签：${s.tags.join(' / ')} · 状态：${s.moderation}`));
    const previewSrc = s.preview;
    if (previewSrc) {
      const preview = el('img') as HTMLImageElement;
      preview.src = previewSrc;
      preview.style.maxWidth = '100%';
      preview.style.maxHeight = '240px';
      box.append(preview);
    }
    const stats = el('div', 'wb-note', `浏览 ${s.views} · 运行 ${s.runs} · Fork ${s.forks} · 赞 ${s.likes} · 收藏 ${s.favorites}` +
      ` · 最近结果哈希 ${s.runSummary.lastResultHash?.slice(0, 12) ?? '—'} · 能量漂移 ${s.runSummary.lastEnergyDrift?.toExponential(2) ?? '—'}`);
    box.append(stats);

    const actions = el('div', 'wb-row');
    const mk = (label: string, fn: () => unknown): HTMLButtonElement => {
      const b = el('button', 'btn', label) as HTMLButtonElement;
      b.type = 'button';
      b.addEventListener('click', () => void Promise.resolve(fn()).catch((err: unknown) => {
        this.overlay.setStatus(err instanceof Error ? err.message : String(err), 'error');
      }));
      return b;
    };
    actions.append(
      mk(s.likedBy.includes(this.user.id) ? '取消点赞' : '点赞', async () => {
        const next = this.mode === 'api' ? await this.api.like(s.id) : await this.localService.like(s.id, this.user);
        this.selected = next; this.render();
      }),
      mk(s.favoritedBy.includes(this.user.id) ? '取消收藏' : '收藏', async () => {
        const next = this.mode === 'api' ? await this.api.favorite(s.id) : await this.localService.favorite(s.id, this.user);
        this.selected = next; this.render();
      }),
      mk('Fork / Remix', async () => {
        const next = this.mode === 'api' ? await this.api.fork(s.id) : await this.localService.fork(s.id, this.user);
        this.selected = next; this.overlay.setStatus(`已 Fork：${next.title}`, 'ok'); this.render();
      }),
      mk('复制到当前项目', () => {
        this.cb.applyConfig(s.config, `社区场景：${s.title} v${s.version}`);
        this.cb.toast('已复制到当前项目', 'ok');
      }),
      mk('导出场景 JSON', async () => {
        const text = this.mode === 'api' ? JSON.stringify(s, null, 2) : await this.localService.exportScene(s.id);
        downloadBlob(`scene-${s.id}.json`, text, 'application/json');
      }),
      mk('生成嵌入代码', () => { this.tab = 'embed'; this.render(); }),
      mk('查看作者主页', async () => {
        const a = this.mode === 'api' ? await this.api.getAuthor(s.authorId) : await this.localService.getAuthor(s.authorId);
        this.overlay.setStatus(`作者 ${a.name} · 公开场景 ${a.scenes.length} 个 · 加入于 ${a.joinedAt.slice(0, 10)}`, 'info');
      }),
    );
    box.append(actions);

    box.append(el('div', 'wb-section-title', `版本历史（${s.versions.length}）`));
    for (const v of s.versions) {
      const row = el('div', 'wb-note', `v${v.version} · ${v.createdAt.slice(0, 19)} · ${v.changelog} · hash=${v.configHash.slice(0, 12)}`);
      const restore = el('button', 'btn', '载入此版本') as HTMLButtonElement;
      restore.type = 'button';
      restore.addEventListener('click', () => {
        this.cb.applyConfig(v.config, `${s.title} v${v.version}`);
        this.cb.toast(`已载入 ${s.title} v${v.version}`, 'ok');
      });
      row.append(restore);
      box.append(row);
    }

    const reportRow = el('div', 'wb-row');
    const reason = el('input') as HTMLInputElement; reason.placeholder = '举报原因（1..300 字）';
    reportRow.append(reason, mk('举报', () => {
      const text = reason.value.trim();
      if (!text) throw new Error('请输入举报原因');
      return this.mode === 'api' ? this.api.report(s.id, text) : this.localService.report(s.id, this.user, text);
    }));
    box.append(el('div', 'wb-section-title', '举报与审核'), reportRow);

    box.append(el('div', 'wb-section-title', '评论与回复'));
    const commentText = el('input') as HTMLInputElement; commentText.placeholder = '发表评论';
    const commentRow = el('div', 'wb-row');
    commentRow.append(commentText, mk('发表', () => {
      const text = commentText.value.trim();
      if (!text) throw new Error('评论不能为空');
      return this.mode === 'api' ? this.api.comment(s.id, text) : this.localService.comment(s.id, this.user, text);
    }));
    box.append(commentRow);
    void this.detailComments(s.id).then((comments) => {
      for (const c of comments) {
        box.append(el('div', 'wb-note', `[${c.authorName}] ${c.text}${c.parentId ? `（回复 ${c.parentId}）` : ''}`));
      }
    });
    this.content.append(box);
  }

  private renderEmbed(): void {
    const box = el('div', 'wb-section');
    box.append(el('div', 'wb-section-title', '可嵌入实验生成器'));
    const scene = this.selected?.id ?? this.page.items[0]?.id ?? '';
    const sceneId = el('input') as HTMLInputElement; sceneId.value = scene; sceneId.placeholder = '场景 ID';
    const readonly = el('input') as HTMLInputElement; readonly.type = 'checkbox'; readonly.checked = true;
    const autoplay = el('input') as HTMLInputElement; autoplay.type = 'checkbox'; autoplay.checked = true;
    const hideUI = el('input') as HTMLInputElement; hideUI.type = 'checkbox';
    const hidePanel = el('input') as HTMLInputElement; hidePanel.type = 'checkbox';
    const startAt = el('input') as HTMLInputElement; startAt.type = 'number'; startAt.value = '0';
    const endAt = el('input') as HTMLInputElement; endAt.type = 'number'; endAt.value = '1000';
    const theme = el('select') as HTMLSelectElement;
    theme.append(el('option', '', 'dark') as HTMLOptionElement, el('option', '', 'light') as HTMLOptionElement);
    const locale = el('select') as HTMLSelectElement;
    locale.append(el('option', '', 'zh-CN') as HTMLOptionElement, el('option', '', 'en-US') as HTMLOptionElement);
    const allowed = el('input') as HTMLInputElement; allowed.value = 'play,pause,reset,seek,setSpeed';
    const code = el('textarea') as HTMLTextAreaElement; code.rows = 4; code.readOnly = true;
    const generate = el('button', 'btn', '生成嵌入代码') as HTMLButtonElement;
    generate.type = 'button';
    generate.addEventListener('click', () => {
      const q = buildEmbedQuery({
        scene: sceneId.value.trim(),
        readonly: readonly.checked, autoplay: autoplay.checked,
        hideUI: hideUI.checked, hidePanel: hidePanel.checked,
        startAt: Number(startAt.value) || 0, endAt: Number(endAt.value) || 1000,
        theme: theme.value === 'light' ? 'light' : 'dark',
        locale: locale.value === 'en-US' ? 'en-US' : 'zh-CN',
        allowed: allowed.value.split(',').map((s) => s.trim()).filter(Boolean),
      });
      const src = `${defaultGalleryApiUrl()}/embed.html?${q}`;
      code.value = `<iframe src="${src}" width="800" height="600" allow="autoplay" loading="eager"></iframe>`;
      this.overlay.setStatus('嵌入代码已生成；域名白名单由嵌入页服务端配置', 'ok');
    });
    box.append(
      this.field('场景 ID', sceneId),
      this.field('只读', readonly), this.field('自动播放', autoplay),
      this.field('隐藏 UI', hideUI), this.field('隐藏侧栏', hidePanel),
      this.field('起始时间', startAt), this.field('结束时间', endAt),
      this.field('主题', theme), this.field('语言', locale), this.field('允许操作', allowed),
      generate, code,
    );
    const previewRow = el('div', 'wb-row');
    const previewBtn = el('button', 'btn', '预览嵌入通信') as HTMLButtonElement;
    previewBtn.type = 'button';
    previewBtn.addEventListener('click', () => {
      const parsed = parseEmbedParams(new URLSearchParams(buildEmbedQuery({
        scene: sceneId.value.trim(), readonly: readonly.checked, autoplay: autoplay.checked,
        hideUI: hideUI.checked, hidePanel: hidePanel.checked,
        startAt: Number(startAt.value) || 0, endAt: Number(endAt.value) || 1000,
        theme: theme.value === 'light' ? 'light' : 'dark',
        locale: locale.value === 'en-US' ? 'en-US' : 'zh-CN',
        allowed: allowed.value.split(',').map((s) => s.trim()).filter(Boolean),
      })));
      this.overlay.setStatus(`嵌入参数校验通过：scene=${parsed.scene} · allowed=${parsed.allowed.join(',')}`, 'ok');
    });
    previewRow.append(previewBtn);
    box.append(previewRow);
    this.content.append(box);
  }
}
