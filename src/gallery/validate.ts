/**
 * 五、场景发布与可嵌入实验：外部数据校验、内容安全基础检查与嵌入参数解析。
 */

import { hashObject } from '../workspace/hash';
import {
  SCENE_CATEGORIES, SCENE_LICENSES,
  type EmbedCommand, type EmbedMessage, type EmbedParams,
  type EmbedParentEvent, type PublishSceneInput, type SceneCategory, type SceneLicense,
} from './types';

export const MAX_CONFIG_CHARS = 2_000_000;
export const MAX_DESCRIPTION_CHARS = 4000;
export const MAX_TITLE_CHARS = 120;
export const MAX_TAGS = 10;
const UNSAFE_PATTERN = /<\s*\/?\s*(script|iframe|object|embed|svg|style)|javascript:|on\w+\s*=/i;
const BANNED_WORDS = ['赌博', '色情', '诈骗', '违禁'];

export interface Validation<T> {
  ok: boolean;
  value?: T;
  errors: string[];
}

function cleanText(text: string, max: number, label: string, errors: string[]): string {
  const trimmed = text.trim();
  if (!trimmed) { errors.push(`${label}不能为空`); return ''; }
  if (trimmed.length > max) errors.push(`${label}超过 ${max} 字符上限`);
  if (UNSAFE_PATTERN.test(trimmed)) errors.push(`${label}包含不安全的 HTML/脚本片段`);
  for (const w of BANNED_WORDS) if (trimmed.includes(w)) errors.push(`${label}含违规关键词`);
  return trimmed.slice(0, max);
}

export async function validatePublishInput(raw: unknown): Promise<Validation<PublishSceneInput & { configHash: string }>> {
  const errors: string[] = [];
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, errors: ['发布数据必须为对象'] };
  }
  const input = raw as Record<string, unknown>;
  const title = cleanText(typeof input.title === 'string' ? input.title : '', MAX_TITLE_CHARS, '标题', errors);
  const description = cleanText(typeof input.description === 'string' ? input.description : '', MAX_DESCRIPTION_CHARS, '描述', errors);
  const authorId = typeof input.authorId === 'string' ? input.authorId.trim().slice(0, 64) : '';
  const authorName = cleanText(typeof input.authorName === 'string' ? input.authorName : '', 40, '作者名', errors);
  if (!authorId) errors.push('缺少作者 ID');
  const category = SCENE_CATEGORIES.find((c) => c === input.category);
  const license = SCENE_LICENSES.find((l) => l === input.license);
  if (!category) errors.push('分类无效');
  if (!license) errors.push('许可证无效');
  if (!Array.isArray(input.tags) || input.tags.length > MAX_TAGS) errors.push(`标签数量必须在 0..${MAX_TAGS} 之间`);
  const tags = Array.isArray(input.tags)
    ? [...new Set(input.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim().slice(0, 24)).filter(Boolean))]
    : [];
  for (const t of tags) if (UNSAFE_PATTERN.test(t)) errors.push(`标签 ${t} 含不安全内容`);
  if (input.config === undefined || input.config === null) errors.push('缺少场景配置');

  let configText = '';
  let configHash = '';
  if (input.config !== undefined && input.config !== null) {
    try {
      configText = JSON.stringify(input.config);
      if (!configText) errors.push('场景配置无法序列化');
      else if (configText.length > MAX_CONFIG_CHARS) errors.push(`场景配置超过 ${MAX_CONFIG_CHARS} 字符上限`);
      else configHash = await hashObject(input.config);
    } catch {
      errors.push('场景配置包含不可序列化内容');
    }
  }
  if (input.preview !== undefined && input.preview !== null) {
    if (typeof input.preview !== 'string' || !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(input.preview)) {
      errors.push('预览图仅支持 PNG/JPEG/WebP 的 base64 DataURL');
    } else if (input.preview.length > 1_500_000) errors.push('预览图超过 1.5MB 上限');
  }

  if (errors.length) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    value: {
      title, description, authorId, authorName,
      tags, category: category as SceneCategory, license: license as SceneLicense,
      config: input.config,
      configHash,
      changelog: typeof input.changelog === 'string' ? input.changelog.trim().slice(0, 500) : '首次发布',
      preview: typeof input.preview === 'string' ? input.preview : null,
      runSummary: input.runSummary as PublishSceneInput['runSummary'],
    },
  };
}

const DEFAULT_ALLOWED = ['play', 'pause', 'reset', 'seek', 'setSpeed'];
const ALL_COMMANDS: EmbedCommand[] = ['play', 'pause', 'reset', 'seek', 'setSpeed', 'loadScene'];

/** 解析 URL 查询参数，严格校验嵌入权限与区间。 */
export function parseEmbedParams(input: URLSearchParams | Record<string, string>): EmbedParams {
  const get = (key: string): string | null =>
    input instanceof URLSearchParams ? input.get(key) : (input[key] ?? null);
  const scene = (get('scene') ?? '').trim().slice(0, 64);
  const flag = (key: string, fallback: boolean): boolean => {
    const v = get(key);
    if (v === null) return fallback;
    return v === '1' || v === 'true' || v === 'yes';
  };
  const num = (key: string, fallback: number, min: number, max: number): number => {
    const v = Number(get(key));
    return get(key) !== null && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
  };
  const startAt = num('startAt', 0, 0, 1e9);
  const endAtRaw = num('endAt', 1e9, 0, 1e9);
  const theme = get('theme') === 'light' ? 'light' : 'dark';
  const locale = get('locale') === 'en-US' ? 'en-US' : 'zh-CN';
  const allowedRaw = (get('allowed') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const allowed = allowedRaw.length
    ? allowedRaw.filter((a): a is EmbedCommand => ALL_COMMANDS.includes(a as EmbedCommand))
    : [...DEFAULT_ALLOWED];
  if (flag('readonly', false)) {
    allowed.length = 0;
    allowed.push('play', 'pause', 'seek', 'setSpeed');
  }
  return {
    scene, readonly: flag('readonly', false), autoplay: flag('autoplay', false),
    hideUI: flag('hideUI', false), hidePanel: flag('hidePanel', false),
    startAt, endAt: Math.max(startAt, endAtRaw), theme, locale,
    allowed: [...new Set(allowed)],
  };
}

export function buildEmbedQuery(params: EmbedParams): string {
  const q = new URLSearchParams();
  q.set('embed', '1');
  q.set('scene', params.scene);
  q.set('readonly', String(params.readonly));
  q.set('autoplay', String(params.autoplay));
  q.set('hideUI', String(params.hideUI));
  q.set('hidePanel', String(params.hidePanel));
  q.set('startAt', String(params.startAt));
  q.set('endAt', String(params.endAt));
  q.set('theme', params.theme);
  q.set('locale', params.locale);
  q.set('allowed', params.allowed.join(','));
  return q.toString();
}

const PARENT_EVENTS: EmbedParentEvent[] = ['ready', 'started', 'paused', 'completed', 'error', 'progress', 'event'];

/** 校验 iframe ↔ 父页面消息，拒绝未知类型与非法载荷。 */
export function validateEmbedMessage(raw: unknown): EmbedMessage | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  if (m.channel !== 'nbody-embed/v1' || typeof m.type !== 'string') return null;
  const isEvent = PARENT_EVENTS.includes(m.type as EmbedParentEvent);
  const isCommand = ALL_COMMANDS.includes(m.type as EmbedCommand);
  if (!isEvent && !isCommand) return null;
  const payload = m.payload && typeof m.payload === 'object' && !Array.isArray(m.payload)
    ? m.payload as Record<string, unknown> : undefined;
  return { channel: 'nbody-embed/v1', type: m.type as EmbedParentEvent | EmbedCommand, payload };
}

/** 域名白名单：精确匹配主机名，支持通配符后缀 *.example.com。 */
export function isOriginAllowed(origin: string, whitelist: readonly string[]): boolean {
  if (!origin || whitelist.includes('*')) return whitelist.includes('*');
  try {
    const host = new URL(origin).hostname.toLowerCase();
    return whitelist.some((rule) => {
      let r = rule.trim().toLowerCase();
      if (!r) return false;
      if (r.includes('://')) {
        try { r = new URL(r).hostname.toLowerCase(); } catch { return false; }
      }
      if (r === host) return true;
      if (r.startsWith('*.')) return host.endsWith(r.slice(1)) && host !== r.slice(2);
      return false;
    });
  } catch {
    return false;
  }
}
