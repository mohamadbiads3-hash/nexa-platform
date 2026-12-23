/* NEXA Desktop preload: exposes a tiny, safe desktop flag to the platform UI. */
const { contextBridge } = require('electron');
try {
  contextBridge.exposeInMainWorld('nexaDesktop', {
    isDesktop: true,
    platform: process.platform,
    versions: { electron: process.versions.electron, chrome: process.versions.chrome }
  });
} catch (e) {}
