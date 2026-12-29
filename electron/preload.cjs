/**
 * Electron 预加载：仅通过 contextBridge 暴露受控的原生文件与工作台接口。
 * 渲染进程无法直接访问 Node、fs 或主进程对象。
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('nbodyDesktop', {
  openProject: () => ipcRenderer.invoke('desktop:openProject'),
  saveProject: (payload) => ipcRenderer.invoke('desktop:saveProject', payload),
  saveProjectAs: (payload) => ipcRenderer.invoke('desktop:saveProjectAs', payload),
  openFile: (filePath) => ipcRenderer.invoke('desktop:openFile', filePath),
  getRecentFiles: () => ipcRenderer.invoke('desktop:getRecentFiles'),
  getStatus: () => ipcRenderer.invoke('desktop:getStatus'),
  backupWorkspace: () => ipcRenderer.invoke('desktop:backupWorkspace'),
  onOpenFile: (callback) => {
    const fn = (_event, payload) => callback(payload);
    ipcRenderer.on('desktop:opened-file', fn);
    return () => ipcRenderer.removeListener('desktop:opened-file', fn);
  },
  onSaveRequest: (callback) => {
    const fn = () => callback();
    ipcRenderer.on('desktop:request-save', fn);
    return () => ipcRenderer.removeListener('desktop:request-save', fn);
  },
  notifySaved: () => ipcRenderer.send('desktop:save-complete'),
});
