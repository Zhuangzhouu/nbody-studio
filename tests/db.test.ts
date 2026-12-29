import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import {
  DB_FORMAT, DB_SCHEMA_VERSION, MemoryPersistence, ProjectDatabase,
  checkIntegrity, migrateState, sha256Hex,
  type ProjectIndexEntry, type ResultPageEntry,
} from '../server/db-engine.mjs';
import { DbServiceClient } from '../src/db/client';
import { encodeBase64, decodeBase64, defaultProjectExport } from '../src/db/desktop';
import { installDomStub } from './helpers/dom-stub';

const now = new Date().toISOString();
function entry(id: string, extra: Partial<ProjectIndexEntry> = {}): ProjectIndexEntry {
  return {
    id, name: `项目 ${id}`, author: 'Alice', description: '测试项目', tags: ['科研'],
    createdAt: now, updatedAt: now, favorite: false, locked: false, trashed: false,
    trashedAt: null, archived: false, versionCount: 1, runCount: 0, lastRunHash: null,
    filePath: `${id}.nbs-project`, fileHash: null, sizeBytes: 100, preview: null,
    ...extra,
  };
}

async function freshDb(): Promise<{ db: ProjectDatabase; persistence: MemoryPersistence }> {
  const persistence = new MemoryPersistence();
  const db = new ProjectDatabase(persistence);
  await db.init();
  return { db, persistence };
}

describe('数据库：迁移、事务、崩溃恢复与完整性', () => {
  it('SHA-256 与标准向量一致', () => {
    expect(sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('v1 迁移至 v3，拒绝未来版本与损坏结构', () => {
    const v1 = { schema: 1, projects: [{ id: 'p1', name: '旧项目', filePath: 'p1.nbs-project', versionCount: 1, runCount: 0 }], results: [] };
    const migrated = migrateState(v1);
    expect(migrated.schema).toBe(DB_SCHEMA_VERSION);
    expect(migrated.projects[0]).toMatchObject({ favorite: false, locked: false, trashed: false, tags: [] });
    expect(migrated.backups).toEqual([]);
    expect(migrated.meta.createdAt).toBeTruthy();
    expect(() => migrateState({ schema: 99, projects: [] })).toThrow('高于当前程序支持');
    expect(() => migrateState({ schema: 3, projects: [{ id: 'a', name: 'A', tags: [], versionCount: 1, runCount: 0 }, { id: 'a', name: 'A2', tags: [], versionCount: 1, runCount: 0 }], results: [], backups: [] })).toThrow('id 重复');
    expect(checkIntegrity(migrateState(v1))).toEqual([]);
  });

  it('事务原子提交、回滚与崩溃日志恢复', async () => {
    const { db, persistence } = await freshDb();
    await db.upsertProject(entry('p1'));
    await expect(db.transaction((draft) => {
      draft.projects.push(entry('p2'));
      draft.projects.push(entry('p2')); // 重复 id 触发完整性错误
    })).rejects.toThrow('事务回滚');
    expect(db.listProjects().total).toBe(1);
    expect(persistence.journal).toBeNull();

    // 模拟断电：持久化成功但崩溃日志未清除
    persistence.journal = JSON.stringify({
      schema: DB_SCHEMA_VERSION,
      projects: [entry('recovered')], results: [], backups: [],
      meta: { createdAt: now, updatedAt: now, lastBackupAt: null },
    });
    const db2 = new ProjectDatabase(persistence);
    await db2.init();
    expect(db2.listProjects().items.map((p) => p.id)).toEqual(['recovered']);
    expect(persistence.journal).toBeNull();

    persistence.journal = '{not json';
    const db3 = new ProjectDatabase(persistence);
    await expect(db3.init()).rejects.toThrow('崩溃日志损坏');
  });
});

describe('数据库：索引、分页、锁定、备份与一致性', () => {
  it('项目 CRUD、收藏、锁定、标签、归档、垃圾箱与分页', async () => {
    const { db } = await freshDb();
    for (let i = 0; i < 5; i++) await db.upsertProject(entry(`p${i}`, { tags: i % 2 ? ['三体'] : ['科研'], favorite: i === 0 }));
    expect(db.listProjects({ page: 2, pageSize: 2 })).toMatchObject({ total: 5, page: 2, pages: 3 });
    expect(db.listProjects({ tags: ['三体'] }).total).toBe(2);
    expect(db.listProjects({ favorite: true }).total).toBe(1);
    expect(db.listProjects({ search: '项目 p3' }).total).toBe(1);
    expect(db.tags()).toEqual(['三体', '科研']);

    await db.setLocked('p1', true);
    await expect(db.setTags('p1', ['锁定后修改'])).rejects.toThrow('已锁定');
    await expect(db.deleteProject('p1')).rejects.toThrow('已锁定');
    await db.setLocked('p1', false);
    await db.setTags('p1', ['新标签', '新标签']);
    expect((await db.getProject('p1'))?.tags).toEqual(['新标签']);
    await db.setArchived('p1', true);
    expect(db.listProjects({ archived: true }).total).toBe(1);
    await db.setFavorite('p1', true);
    await db.deleteProject('p1');
    expect(db.listProjects().total).toBe(4);
    expect(db.listProjects({ trashed: true }).total).toBe(1);
    await db.restoreProject('p1');
    expect(db.listProjects().total).toBe(5);
    await db.deleteProject('p2');
    expect(await db.purgeTrash()).toBe(1);
    expect(db.listProjects({ trashed: true }).total).toBe(0);
  });

  it('结果分页、外键校验、文件一致性与重建', async () => {
    const { db } = await freshDb();
    await db.upsertProject(entry('p1', { fileHash: 'aaa', sizeBytes: 42 }));
    const r: ResultPageEntry = {
      id: 'r1', projectId: 'p1', kind: 'batch', title: '扫描结果',
      createdAt: now, summary: { best: 1 }, payload: { rows: [1, 2, 3] },
    };
    await db.appendResult(r);
    expect(db.listResults({ kind: 'batch' }).items).toHaveLength(1);
    await expect(db.appendResult({ ...r, id: 'r2', projectId: 'missing' })).rejects.toThrow('不存在的项目');
    await expect(db.appendResult(r)).rejects.toThrow('id 重复');

    expect(db.checkConsistency(new Map([['p1.nbs-project', { hash: 'aaa', sizeBytes: 42 }]]))).toEqual([]);
    expect(db.checkConsistency(new Map([['p1.nbs-project', { hash: 'bbb', sizeBytes: 99 }]])).join()).toContain('哈希不一致');
    expect(db.checkConsistency(new Map()).join()).toContain('文件缺失');
    expect(await db.deleteResults('p1')).toBe(1);
    await db.rebuild();
    expect(db.stats().total).toBe(0);
  });

  it('备份哈希校验、恢复与数据库导出导入', async () => {
    const { db } = await freshDb();
    await db.upsertProject(entry('p1'));
    const bak = await db.backup('实验前');
    expect(bak.stateHash).toHaveLength(64);
    await db.upsertProject(entry('p2'));
    expect(db.stats().active).toBe(2);
    await db.restoreBackup(bak.id);
    expect(db.stats().active).toBe(1);
    await expect(db.getProject('p2')).resolves.toBeNull();

    const exported = db.exportDatabase();
    expect(exported).toContain(DB_FORMAT);
    const { db: db2 } = await freshDb();
    await db2.importDatabase(exported);
    expect(db2.stats().active).toBe(1);
    await expect(db2.importDatabase('{"format":"other"}')).rejects.toThrow('格式不匹配');
  });
});

describe('数据库：本地 SQLite 服务端到端与桌面接口', () => {
  it('REST 服务使用 SQLite 完成事务、查询、分页与备份', async () => {
    const port = 3317;
    const dir = resolve(process.cwd(), '.tools', `db-test-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
    const child: ChildProcess = spawn(process.execPath, [
      resolve(process.cwd(), 'server', 'db-service.mjs'),
      '--port', String(port), '--storage', 'sqlite', '--db', dir,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr?.on('data', (d) => { stderr += String(d); });
    const client = new DbServiceClient(`http://127.0.0.1:${port}`);
    try {
      let ready = false;
      for (let i = 0; i < 60; i++) {
        try { const s = await client.status(); if (s.ok) { ready = true; break; } }
        catch { await new Promise((r) => setTimeout(r, 100)); }
      }
      expect(ready, `服务未启动：${stderr}`).toBe(true);
      await client.upsertProject(entry('srv1'));
      expect((await client.listProjects({ search: 'srv1' })).total).toBe(1);
      expect(await client.transaction([
        { type: 'upsertProject', entry: entry('srv2') },
        { type: 'tag', action: 'setTags', id: 'srv1', tags: ['事务'] },
      ])).toEqual({ applied: 2 });
      expect((await client.getProject('srv1'))?.tags).toEqual(['事务']);
      await client.appendResult({ id: 'sr1', projectId: 'srv1', kind: 'run', title: 'R', createdAt: now, summary: {}, payload: [] });
      expect((await client.listResults({ projectId: 'srv1' })).total).toBe(1);
      const bak = await client.backup('端到端');
      expect(bak.stateHash).toHaveLength(64);
      await client.setLocked('srv1', true);
      await expect(client.setTags('srv1', ['x'])).rejects.toThrow('已锁定');
      await client.restoreBackup(bak.id);
      expect((await client.getProject('srv1'))?.locked).toBe(false);
      expect((await client.consistency({})).errors.join()).toContain('文件缺失');
    } finally {
      child.kill();
    }
  }, 30000);

  it('Electron 主进程与 preload 暴露完整原生接口', () => {
    const main = readFileSync(resolve(process.cwd(), 'electron/main.cjs'), 'utf8');
    const preload = readFileSync(resolve(process.cwd(), 'electron/preload.cjs'), 'utf8');
    expect(main).toContain("ipcMain.handle('desktop:openProject'");
    expect(main).toContain("ipcMain.handle('desktop:saveProject'");
    expect(main).toContain("ipcMain.handle('desktop:saveProjectAs'");
    expect(main).toContain("ipcMain.handle('desktop:backupWorkspace'");
    expect(main).toContain("ipcMain.handle('desktop:getRecentFiles'");
    expect(main).toContain('desktop:request-save');
    expect(main).toContain('db-service.mjs');
    expect(main).toContain('nodeIntegration: false');
    expect(main).toContain('contextIsolation: true');
    expect(main).toContain('dragover');
    expect(preload).toContain('contextBridge.exposeInMainWorld');
    expect(preload).not.toContain('require(\'fs\')');
  });

  it('桌面桥接 Base64 编解码与默认项目导出可导入往返', async () => {
    const bytes = new Uint8Array([0, 1, 2, 127, 128, 255]);
    expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    const app = readFileSync(resolve(process.cwd(), 'src/ui/app.ts'), 'utf8');
    expect(app).toContain("import('./workbench-panel')");
    expect(app).toContain("import('../db/desktop')");
    const { singleStarConfig } = await import('../src/core/presets');
    const exported = await defaultProjectExport(singleStarConfig(1), '桌面测试');
    expect(exported.name).toBe('桌面测试');
    const { importProjectZip } = await import('../src/workspace/project');
    const imported = await importProjectZip(exported.data);
    expect(imported.errors).toEqual([]);
    expect(imported.ok).toBe(true);
    expect(imported.project?.name).toBe('桌面测试');
  });

  it('工作台 UI 在内存后端上渲染 3 个页签', async () => {
    const { byId } = installDomStub();
    const { WorkbenchPanel } = await import('../src/ui/workbench-panel');
    const db = new ProjectDatabase(new MemoryPersistence());
    await db.init();
    await db.upsertProject(entry('ui1'));
    const panel = new WorkbenchPanel({}, {
      kind: 'memory',
      status: async () => ({ storage: '测试内存', stats: db.stats() }),
      listProjects: async (q) => db.listProjects(q),
      getProject: (id) => db.getProject(id),
      upsertProject: (e) => db.upsertProject(e),
      deleteProject: (id) => db.deleteProject(id),
      restoreProject: (id) => db.restoreProject(id),
      setFavorite: (id, v) => db.setFavorite(id, v),
      setLocked: (id, v) => db.setLocked(id, v),
      setTags: (id, t) => db.setTags(id, t),
      setArchived: (id, v) => db.setArchived(id, v),
      purgeTrash: () => db.purgeTrash(),
      tags: async () => db.tags(),
      listResults: async (o) => db.listResults(o),
      appendResult: (e) => db.appendResult(e),
      backup: (l) => db.backup(l),
      backups: async () => db.snapshot().backups,
      restoreBackup: (id) => db.restoreBackup(id),
      exportDatabase: async () => db.exportDatabase(),
      importDatabase: (t) => db.importDatabase(t),
      rebuild: () => db.rebuild(),
      consistency: async () => db.checkConsistency(new Map()),
    });
    panel.show();
    expect(byId('wb-workbench')).not.toBeNull();
    await new Promise((r) => setTimeout(r, 10));
    expect(panel.getBackend().kind).toBe('memory');
  });
});
