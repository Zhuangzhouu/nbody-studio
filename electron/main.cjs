/**
 * Electron 主进程：加载 Vite 构建产物，提供原生文件打开/保存/另存为、
 * 拖放打开、最近文件、窗口恢复、退出确认、未保存提示、自动备份、
 * 崩溃日志与本地 SQLite 数据库服务管理。物理计算仍在渲染进程 Worker 中。
 */
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const isDev = process.env.NODE_ENV === 'development';
const userData = app.getPath('userData');
const logDir = path.join(userData, 'logs');
const backupDir = path.join(userData, 'backups');
const recentFile = path.join(userData, 'recent-files.json');
const windowStateFile = path.join(userData, 'window-state.json');
for (const d of [logDir, backupDir]) fs.mkdirSync(d, { recursive: true });

function log(level, message) {
  const line = `[${new Date().toISOString()}] ${level} ${message}\n`;
  try { fs.appendFileSync(path.join(logDir, 'desktop.log'), line, 'utf8'); }
  catch { /* 日志写入失败不影响主程序 */ }
  console.log(line.trimEnd());
}

function readJson(file, fallback) {
  try { return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback; }
  catch { return fallback; }
}
function writeJson(file, data) {
  try { fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8'); }
  catch (err) { log('ERROR', `写入 ${file} 失败：${err.message}`); }
}

const dbState = { status: 'stopped', error: null, port: 3301, pid: null };
let dbProcess = null;

function startDbService() {
  const dbScript = path.join(__dirname, '..', 'server', 'db-service.mjs');
  if (!fs.existsSync(dbScript)) {
    dbState.status = 'unavailable';
    dbState.error = '缺少 server/db-service.mjs';
    log('WARN', dbState.error);
    return;
  }
  // Electron 28 内置 Node 18 无 node:sqlite，因此使用系统 PATH 中的 Node 22+ 启动独立数据库服务。
  try {
    dbProcess = spawn('node', [dbScript, '--port', String(dbState.port), '--db', path.join(userData, 'db')], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    dbState.pid = dbProcess.pid ?? null;
    dbState.status = 'starting';
    dbProcess.stdout.on('data', (d) => {
      const s = String(d).trim();
      log('INFO', `[db-service] ${s}`);
      if (s.includes('已启动')) dbState.status = 'running';
    });
    dbProcess.stderr.on('data', (d) => log('ERROR', `[db-service] ${String(d).trim()}`));
    dbProcess.on('error', (err) => {
      dbState.status = 'unavailable';
      dbState.error = `无法启动 Node 数据库服务（需要 Node 22+）：${err.message}`;
      log('ERROR', dbState.error);
    });
    dbProcess.on('exit', (code) => {
      if (dbState.status !== 'unavailable') {
        dbState.status = 'stopped';
        dbState.error = `数据库服务退出，代码 ${code}`;
        log('WARN', dbState.error);
      }
    });
  } catch (err) {
    dbState.status = 'unavailable';
    dbState.error = String(err);
    log('ERROR', dbState.error);
  }
}

function recentFiles() {
  return readJson(recentFile, []).filter((f) => fs.existsSync(f));
}
function pushRecent(file) {
  const list = [file, ...recentFiles().filter((f) => f !== file)].slice(0, 20);
  writeJson(recentFile, list);
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  writeJson(windowStateFile, { ...win.getBounds(), maximized: win.isMaximized() });
}

function createWindow() {
  const saved = readJson(windowStateFile, {});
  const win = new BrowserWindow({
    width: saved.width || 1500,
    height: saved.height || 950,
    x: saved.x,
    y: saved.y,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: '#04070e',
    title: 'N-Body Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
    },
  });
  if (saved.maximized) win.maximize();
  win.on('resize', () => saveWindowState(win));
  win.on('move', () => saveWindowState(win));

  const url = isDev
    ? 'http://localhost:5173/'
    : `file://${path.join(__dirname, '../dist/index.html').replace(/\\/g, '/')}`;
  win.loadURL(url);
  log('INFO', `加载页面：${url}`);

  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith('http')) shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, target) => {
    if (isDev && target.startsWith('http://localhost:5173')) return;
    if (target.startsWith('file://') || target.startsWith('data:')) return;
    e.preventDefault();
  });

  // 拖放项目文件到窗口：由 preload 暴露的受控接口转发给渲染进程。
  win.webContents.on('did-finish-load', () => {
    void win.webContents.executeJavaScript(`
      (() => {
        if (window.__nbodyDropInstalled) return;
        window.__nbodyDropInstalled = true;
        window.addEventListener('dragover', (e) => e.preventDefault());
        window.addEventListener('drop', (e) => {
          e.preventDefault();
          const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
          if (f && f.path && window.nbodyDesktop) window.nbodyDesktop.openFile(f.path);
        });
      })();
    `).catch((err) => log('WARN', `安装拖放监听失败：${err.message}`));
  });

  // 退出确认：提示未保存修改，并允许渲染进程先保存。
  let closing = false;
  win.on('close', (e) => {
    if (closing) { saveWindowState(win); return; }
    e.preventDefault();
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['保存并退出', '直接退出', '取消'],
      defaultId: 0,
      cancelId: 2,
      title: '确认退出',
      message: '是否保存未保存的项目修改？',
    });
    if (choice === 2) return;
    if (choice === 0) {
      let done = false;
      let timer = null;
      const finish = () => {
        if (done) return;
        done = true;
        if (timer) clearTimeout(timer);
        ipcMain.removeListener('desktop:save-complete', finish);
        closing = true;
        win.close();
      };
      ipcMain.once('desktop:save-complete', finish);
      timer = setTimeout(() => {
        log('WARN', '渲染进程保存确认超时，按直接退出处理');
        finish();
      }, 5000);
      win.webContents.send('desktop:request-save');
      return;
    }
    closing = true;
    win.close();
  });

  const menu = Menu.buildFromTemplate([
    {
      label: '文件',
      submenu: [
        {
          label: '打开项目…', accelerator: 'CmdOrCtrl+O',
          click: () => void openProjectDialog(win).then((p) => { if (p) win.webContents.send('desktop:opened-file', p); }),
        },
        {
          label: '最近文件',
          submenu: recentFiles().length
            ? recentFiles().map((f) => ({ label: path.basename(f), click: () => win.webContents.send('desktop:opened-file', { name: path.basename(f), text: fs.readFileSync(f, 'utf8'), filePath: f }) }))
            : [{ label: '无', enabled: false }],
        },
        { type: 'separator' },
        { label: '保存项目', accelerator: 'CmdOrCtrl+S', click: () => win.webContents.send('desktop:request-save') },
        { label: '重新加载', accelerator: 'CmdOrCtrl+R', click: () => win.reload() },
        { type: 'separator' },
        { label: '退出', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '全屏', accelerator: 'F11', click: () => win.setFullScreen(!win.isFullScreen()) },
        { label: '开发者工具', accelerator: 'F12', click: () => win.webContents.toggleDevTools() },
      ],
    },
    {
      label: '数据',
      submenu: [
        { label: '立即备份项目文件', click: () => { const r = backupWorkspaceNow(); dialog.showMessageBox(win, { type: 'info', title: '备份完成', message: `已备份 ${r.created} 个项目文件` }); } },
        { label: '数据库服务状态', click: () => dialog.showMessageBox(win, { type: dbState.status === 'running' ? 'info' : 'warning', title: '本地数据库服务', message: `状态：${dbState.status}\n端口：${dbState.port}\n错误：${dbState.error ?? '无'}` }) },
      ],
    },
    {
      label: '帮助',
      submenu: [
        { label: '项目主页', click: () => shell.openExternal('https://github.com/joe/nbody-studio') },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);
  return win;
}

function readProjectFile(filePath) {
  if (typeof filePath !== 'string' || !fs.existsSync(filePath)) throw new Error(`文件不存在：${String(filePath)}`);
  const isZip = /\.(zip|nbs-project)$/i.test(filePath);
  const text = isZip ? fs.readFileSync(filePath).toString('base64') : fs.readFileSync(filePath, 'utf8');
  pushRecent(filePath);
  return { name: path.basename(filePath), filePath, binary: isZip, text };
}

async function openProjectDialog(win) {
  const r = await dialog.showOpenDialog(win, {
    title: '打开 N-Body Studio 项目',
    filters: [{ name: 'N-Body 项目', extensions: ['nbs-project', 'json', 'zip'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths.length) return null;
  return readProjectFile(r.filePaths[0]);
}

function backupWorkspaceNow() {
  const files = recentFiles();
  if (!files.length) return { created: 0 };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const target = path.join(backupDir, stamp);
  fs.mkdirSync(target, { recursive: true });
  let created = 0;
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    fs.copyFileSync(f, path.join(target, path.basename(f)));
    created++;
  }
  log('INFO', `已自动备份 ${created} 个项目文件至 ${target}`);
  return { created, target };
}

ipcMain.handle('desktop:openProject', () => openProjectDialog(BrowserWindow.getFocusedWindow() ?? undefined));

ipcMain.handle('desktop:openFile', (_e, filePath) => {
  const payload = readProjectFile(filePath);
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send('desktop:opened-file', payload);
  return payload;
});

async function writeProject(payload, asNew) {
  if (!payload || typeof payload.content !== 'string') throw new Error('保存内容必须是字符串');
  let target = asNew || !payload.filePath ? null : payload.filePath;
  if (!target) {
    const r = await dialog.showSaveDialog({
      title: '保存项目',
      defaultPath: path.join(app.getPath('documents'), `${payload.name || 'project'}.nbs-project`),
      filters: [{ name: 'N-Body 项目', extensions: ['nbs-project', 'json'] }],
    });
    if (r.canceled || !r.filePath) return null;
    target = r.filePath;
  }
  const buf = payload.binary ? Buffer.from(payload.content, 'base64') : Buffer.from(payload.content, 'utf8');
  if (buf.length > 128 * 1024 * 1024) throw new Error('项目文件超过 128MB 上限');
  const tmp = `${target}.tmp`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, target);
  pushRecent(target);
  log('INFO', `已保存项目：${target} (${buf.length} 字节)`);
  return { filePath: target, sizeBytes: buf.length };
}

ipcMain.handle('desktop:saveProject', (_e, payload) => writeProject(payload, false));
ipcMain.handle('desktop:saveProjectAs', (_e, payload) => writeProject(payload, true));
ipcMain.handle('desktop:getRecentFiles', () => recentFiles());
ipcMain.handle('desktop:getStatus', () => ({
  appVersion: app.getVersion(),
  electron: process.versions.electron,
  node: process.versions.node,
  platform: process.platform,
  userData,
  db: { ...dbState },
  recentCount: recentFiles().length,
  logFile: path.join(logDir, 'desktop.log'),
}));

ipcMain.handle('desktop:backupWorkspace', () => backupWorkspaceNow());

app.whenReady().then(() => {
  startDbService();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  try {
    const payload = readProjectFile(filePath);
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send('desktop:opened-file', payload);
  } catch (err) { log('ERROR', `打开外部文件失败：${err.message}`); }
});

app.on('render-process-gone', (_e, _w, details) => {
  log('ERROR', `渲染进程异常退出：${JSON.stringify(details)}`);
});
app.on('child-process-gone', (_e, details) => {
  log('ERROR', `子进程异常退出：${JSON.stringify(details)}`);
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', () => {
  if (dbProcess && !dbProcess.killed) dbProcess.kill();
});
