/**
 * 七、浏览器 IndexedDB 持久化：只保存项目索引与缓存，不保存项目文件真源。
 * 支持存储配额提示、原子状态写入与崩溃日志。
 */

import type { DatabasePersistence, DatabaseState } from './core';

const DB_NAME = 'nbody-studio-db';
const DB_VERSION = 1;
const STORE_STATE = 'state';
const STORE_BACKUPS = 'backups';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前浏览器不支持 IndexedDB，无法持久化项目索引；请导出项目文件备份'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_STATE)) db.createObjectStore(STORE_STATE);
      if (!db.objectStoreNames.contains(STORE_BACKUPS)) db.createObjectStore(STORE_BACKUPS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error(`IndexedDB 打开失败：${req.error?.message ?? '未知原因'}`));
    req.onblocked = () => reject(new Error('IndexedDB 被其他标签页阻塞，请关闭其他标签页后重试'));
  });
}

function tx<T>(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(new Error(`IndexedDB 操作失败：${req.error?.message ?? '未知原因'}`));
    t.onabort = () => reject(new Error('IndexedDB 事务中止（可能存储空间不足）'));
  });
}

export class IndexedDbPersistence implements DatabasePersistence {
  private dbPromise: Promise<IDBDatabase> | null = null;

  private get db(): Promise<IDBDatabase> {
    return (this.dbPromise ??= openDb());
  }

  async load(): Promise<DatabaseState | null> {
    const db = await this.db;
    const raw = await tx<unknown>(db, STORE_STATE, 'readonly', (s) => s.get('current'));
    return (raw as DatabaseState | undefined) ?? null;
  }

  async save(state: DatabaseState): Promise<void> {
    const db = await this.db;
    await tx(db, STORE_STATE, 'readwrite', (s) => s.put(state, 'current'));
  }

  async loadJournal(): Promise<string | null> {
    const db = await this.db;
    const raw = await tx<unknown>(db, STORE_STATE, 'readonly', (s) => s.get('journal'));
    return typeof raw === 'string' ? raw : null;
  }

  async saveJournal(text: string): Promise<void> {
    const db = await this.db;
    await tx(db, STORE_STATE, 'readwrite', (s) => s.put(text, 'journal'));
  }

  async clearJournal(): Promise<void> {
    const db = await this.db;
    await tx(db, STORE_STATE, 'readwrite', (s) => s.delete('journal'));
  }

  async saveBackupData(id: string, data: string): Promise<void> {
    const db = await this.db;
    await tx(db, STORE_BACKUPS, 'readwrite', (s) => s.put(data, id));
  }

  async loadBackupData(id: string): Promise<string | null> {
    const db = await this.db;
    const raw = await tx<unknown>(db, STORE_BACKUPS, 'readonly', (s) => s.get(id));
    return typeof raw === 'string' ? raw : null;
  }
}

/** 查询浏览器存储配额，用于空间不足提示。 */
export async function storageEstimate(): Promise<{ usage: number; quota: number; percent: number } | null> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) return null;
  const e = await navigator.storage.estimate();
  const usage = e.usage ?? 0;
  const quota = e.quota ?? 0;
  return { usage, quota, percent: quota > 0 ? Math.round((usage / quota) * 1000) / 10 : 0 };
}
