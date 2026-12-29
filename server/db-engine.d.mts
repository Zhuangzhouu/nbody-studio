export const DB_SCHEMA_VERSION: 3;
export const DB_FORMAT: 'nbody-studio/db/v3';

export type ResultKind = 'run' | 'batch' | 'analysis' | 'collab' | 'gallery' | 'plugin';

export interface ProjectPreview {
  bodyCount: number;
  solver: string;
  dimensions: number;
}

export interface ProjectIndexEntry {
  id: string;
  name: string;
  author: string;
  description: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
  favorite: boolean;
  locked: boolean;
  trashed: boolean;
  trashedAt: string | null;
  archived: boolean;
  versionCount: number;
  runCount: number;
  lastRunHash: string | null;
  filePath: string;
  fileHash: string | null;
  sizeBytes: number;
  preview: ProjectPreview | null;
}

export interface ResultPageEntry {
  id: string;
  projectId: string;
  kind: ResultKind;
  title: string;
  createdAt: string;
  summary: Record<string, unknown>;
  payload: unknown;
}

export interface BackupRecord {
  id: string;
  createdAt: string;
  label: string;
  stateHash: string;
  sizeBytes: number;
}

export interface DatabaseState {
  schema: 3;
  projects: ProjectIndexEntry[];
  results: ResultPageEntry[];
  backups: BackupRecord[];
  meta: { createdAt: string; updatedAt: string; lastBackupAt: string | null };
}

export interface DatabasePersistence {
  load(): Promise<DatabaseState | null>;
  save(state: DatabaseState): Promise<void>;
  loadJournal(): Promise<string | null>;
  saveJournal(text: string): Promise<void>;
  clearJournal(): Promise<void>;
  saveBackupData?(id: string, data: string): Promise<void>;
  loadBackupData(id: string): Promise<string | null>;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}

export interface ProjectListQuery {
  search?: string;
  tags?: string[];
  author?: string;
  favorite?: boolean;
  trashed?: boolean;
  archived?: boolean;
  locked?: boolean;
  sort?: 'updatedAt' | 'createdAt' | 'name';
  order?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
}

export interface DatabaseStats {
  total: number;
  active: number;
  trashed: number;
  favorites: number;
  locked: number;
  archived: number;
  results: number;
  backups: number;
  integrityErrors: string[];
  consistencyErrors: string[];
  sizeBytes: number;
}

export function sha256Hex(input: string): string;
export function checkIntegrity(state: DatabaseState): string[];
export function migrateState(raw: unknown, target?: number): DatabaseState;

export class ProjectDatabase {
  constructor(persistence: DatabasePersistence);
  readonly ready: boolean;
  init(): Promise<DatabaseState>;
  snapshot(): DatabaseState;
  transaction<T>(fn: (draft: DatabaseState) => T): Promise<T>;
  upsertProject(entry: ProjectIndexEntry): Promise<ProjectIndexEntry>;
  getProject(id: string): Promise<ProjectIndexEntry | null>;
  deleteProject(id: string): Promise<ProjectIndexEntry>;
  restoreProject(id: string): Promise<ProjectIndexEntry>;
  purgeTrash(): Promise<number>;
  setFavorite(id: string, favorite: boolean): Promise<void>;
  setLocked(id: string, locked: boolean): Promise<void>;
  setTags(id: string, tags: string[]): Promise<void>;
  setArchived(id: string, archived: boolean): Promise<void>;
  listProjects(query?: ProjectListQuery): Page<ProjectIndexEntry>;
  tags(): string[];
  appendResult(entry: ResultPageEntry): Promise<ResultPageEntry>;
  listResults(opts?: { projectId?: string; kind?: ResultKind; page?: number; pageSize?: number }): Page<ResultPageEntry>;
  deleteResults(projectId: string): Promise<number>;
  checkConsistency(files: Map<string, { hash?: string | null; sizeBytes?: number }>): string[];
  backup(label?: string): Promise<BackupRecord>;
  restoreBackup(id: string): Promise<DatabaseState>;
  exportDatabase(): string;
  importDatabase(text: string): Promise<DatabaseState>;
  rebuild(): Promise<void>;
  stats(files?: Map<string, { hash?: string | null; sizeBytes?: number }>): DatabaseStats;
}

export class MemoryPersistence implements DatabasePersistence {
  state: DatabaseState | null;
  journal: string | null;
  backups: Map<string, string>;
  load(): Promise<DatabaseState | null>;
  save(state: DatabaseState): Promise<void>;
  loadJournal(): Promise<string | null>;
  saveJournal(text: string): Promise<void>;
  clearJournal(): Promise<void>;
  saveBackupData(id: string, data: string): Promise<void>;
  loadBackupData(id: string): Promise<string | null>;
}
