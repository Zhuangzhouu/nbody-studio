/**
 * 五、场景发布、社区画廊与可嵌入实验：共享类型契约。
 */

export const SCENE_CATEGORIES = ['教学', '三体', '恒星演化', '黑洞', '游戏', '艺术', '科研'] as const;
export type SceneCategory = typeof SCENE_CATEGORIES[number];

export const SCENE_LICENSES = ['CC0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'MIT', '私有'] as const;
export type SceneLicense = typeof SCENE_LICENSES[number];

export type ModerationStatus = 'published' | 'pending' | 'rejected' | 'unlisted';
export type GallerySort = 'hot' | 'latest' | 'most-runs' | 'most-favorites';

export interface SceneVersion {
  version: number;
  createdAt: string;
  changelog: string;
  configHash: string;
  config: unknown;
  runSummary?: RunSummary;
}

export interface RunSummary {
  runs: number;
  lastResultHash: string | null;
  lastStatus: string | null;
  lastDurationMs: number | null;
  lastStep: number | null;
  lastEnergyDrift: number | null;
}

export interface SceneComment {
  id: string;
  sceneId: string;
  authorId: string;
  authorName: string;
  text: string;
  parentId: string | null;
  createdAt: string;
  status: 'visible' | 'hidden';
}

export interface SceneReport {
  id: string;
  sceneId: string;
  reason: string;
  reporterId: string;
  createdAt: string;
  status: 'open' | 'resolved' | 'dismissed';
}

export interface Scene {
  id: string;
  title: string;
  description: string;
  authorId: string;
  authorName: string;
  version: number;
  tags: string[];
  category: SceneCategory;
  license: SceneLicense;
  createdAt: string;
  updatedAt: string;
  config: unknown;
  configHash: string;
  preview: string | null;
  runSummary: RunSummary;
  versions: SceneVersion[];
  views: number;
  runs: number;
  forks: number;
  likes: number;
  favorites: number;
  likedBy: string[];
  favoritedBy: string[];
  moderation: ModerationStatus;
  moderationNote: string | null;
  attachments: string[];
  /** Fork / Remix 来源场景 ID。 */
  forkedFrom?: string;
}

export interface PublishSceneInput {
  title: string;
  description: string;
  authorId: string;
  authorName: string;
  tags: string[];
  category: SceneCategory;
  license: SceneLicense;
  config: unknown;
  changelog?: string;
  preview?: string | null;
  runSummary?: RunSummary;
}

export interface AuthorProfile {
  id: string;
  name: string;
  bio: string;
  joinedAt: string;
}

export interface GalleryQuery {
  category?: SceneCategory;
  tag?: string;
  author?: string;
  version?: number;
  license?: SceneLicense;
  search?: string;
  sort?: GallerySort;
  page?: number;
  pageSize?: number;
}

export interface GalleryPage {
  items: Scene[];
  total: number;
  page: number;
  pageSize: number;
}

export interface GalleryUser {
  id: string;
  name: string;
  role: 'user' | 'moderator' | 'admin';
  token?: string;
}

export interface EmbedParams {
  scene: string;
  readonly: boolean;
  autoplay: boolean;
  hideUI: boolean;
  hidePanel: boolean;
  startAt: number;
  endAt: number;
  theme: 'dark' | 'light';
  locale: 'zh-CN' | 'en-US';
  allowed: string[];
}

export type EmbedParentEvent =
  | 'ready' | 'started' | 'paused' | 'completed' | 'error' | 'progress' | 'event';
export type EmbedCommand =
  | 'play' | 'pause' | 'reset' | 'seek' | 'setSpeed' | 'loadScene';

export interface EmbedMessage {
  channel: 'nbody-embed/v1';
  type: EmbedParentEvent | EmbedCommand;
  payload?: Record<string, unknown>;
}
