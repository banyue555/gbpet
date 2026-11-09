const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('petApi', {
  onTick: (cb) => ipcRenderer.on('pet:tick', (_e, data) => cb(data)),
  onGrokEvent: (cb) => ipcRenderer.on('pet:grok-event', (_e, evt) => cb(evt)),
  onConfig: (cb) => ipcRenderer.on('pet:config', (_e, cfg) => cb(cfg)),
  setIgnoreMouse: (ignore) => ipcRenderer.send('pet:ignore-mouse', Boolean(ignore)),
  moveWindowBy: (dx, dy) => ipcRenderer.send('pet:move-by', { dx, dy }),
  openGrok: () => ipcRenderer.send('pet:open-grok'),
  showContextMenu: () => ipcRenderer.send('pet:context-menu')
})
