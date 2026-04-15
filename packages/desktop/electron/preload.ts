import { contextBridge } from 'electron'

// Placeholder — full BlockworkIPC implementation comes in Task 2
contextBridge.exposeInMainWorld('blockwork', {
  engine: {},
  workflow: {},
  registry: {},
  ai: {},
  fs: {},
})
