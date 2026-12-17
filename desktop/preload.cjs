// The only bridge between the game page and the desktop app. The page sees
// window.boardgamesDesktop and nothing else of Electron or Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('boardgamesDesktop', {
  platform: process.platform,
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
  onSettingsChanged: (fn) => { ipcRenderer.on('settings:changed', (_e, state) => fn(state)); },
  quit: () => ipcRenderer.invoke('app:quit'),
  version: () => ipcRenderer.invoke('app:version'),
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  // The viewer's Twitch login for Join a stream (ui/twitch-viewer.js), stored encrypted.
  login: {
    get: () => ipcRenderer.invoke('login:get'),
    set: (value) => ipcRenderer.invoke('login:set', value),
  },
  // Streamer mode (desktop/main.js): the companion inside the app.
  streamer: {
    get: () => ipcRenderer.invoke('streamer:get'),
    set: (on) => ipcRenderer.invoke('streamer:set', on),
    retry: () => ipcRenderer.invoke('streamer:retry'),
    openPanel: () => ipcRenderer.invoke('streamer:open-panel'),
    openStreamerBotFolder: () => ipcRenderer.invoke('streamer:open-sb-folder'),
    onChange: (fn) => { ipcRenderer.on('streamer:changed', (_e, state) => fn(state)); },
  },
  // Check for updates (desktop/updater.js). Each call answers with the update state.
  updates: {
    get: () => ipcRenderer.invoke('update:get'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onChange: (fn) => { ipcRenderer.on('update:changed', (_e, info) => fn(info)); },
  },
});
