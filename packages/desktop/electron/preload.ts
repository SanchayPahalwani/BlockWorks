import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type {
  BlockworkIPC,
  FrameSchema,
  NodeStatus,
} from '@blockwork/sdk'

// The renderer sees `window.blockwork` as `BlockworkIPC` (see src/env.d.ts).
// Declaring the same type on the preload side closes the loop: every method
// here is forced to match the contract published by @blockwork/sdk, so the
// IPC channel names, argument shapes, and return types stay in lock-step.
const api: BlockworkIPC = {
  engine: {
    loadCsv: (path, maxRows) =>
      ipcRenderer.invoke('engine:loadCsv', path, maxRows),
    schema: (frameId) => ipcRenderer.invoke('engine:schema', frameId),
    filter: (fid, col, op, val) =>
      ipcRenderer.invoke('engine:filter', fid, col, op, val),
    aggregate: (fid, groupBy, opsJson) =>
      ipcRenderer.invoke('engine:aggregate', fid, groupBy, opsJson),
    sort: (fid, col, asc) =>
      ipcRenderer.invoke('engine:sort', fid, col, asc),
    toJsonPage: (fid, offset, limit) =>
      ipcRenderer.invoke('engine:toJsonPage', fid, offset, limit),
    getColumnData: (fid, col) =>
      ipcRenderer.invoke('engine:getColumnData', fid, col),
    columnNames: (fid) => ipcRenderer.invoke('engine:columnNames', fid),
    rowCount: (fid) => ipcRenderer.invoke('engine:rowCount', fid),
    dropFrame: (fid) => ipcRenderer.invoke('engine:dropFrame', fid),
  },
  workflow: {
    sync: (workflow) => ipcRenderer.invoke('workflow:sync', workflow),
    invalidateAndExecute: (nodeId) =>
      ipcRenderer.invoke('workflow:invalidateAndExecute', nodeId),
    executeAll: () => ipcRenderer.invoke('workflow:executeAll'),
    getAvailableColumns: (nodeId, port) =>
      ipcRenderer.invoke('workflow:getAvailableColumns', nodeId, port),
    saveWorkflow: (path) => ipcRenderer.invoke('workflow:saveWorkflow', path),
    loadWorkflow: (path) => ipcRenderer.invoke('workflow:loadWorkflow', path),
    onNodeStatus: (cb) => {
      const handler = (
        _event: IpcRendererEvent,
        data: { nodeId: string; status: NodeStatus },
      ) => cb(data)
      ipcRenderer.on('workflow:nodeStatus', handler)
      return () => ipcRenderer.removeListener('workflow:nodeStatus', handler)
    },
    onSchemasUpdated: (cb) => {
      const handler = (
        _event: IpcRendererEvent,
        data: Record<string, Record<string, FrameSchema | null>>,
      ) => cb(data)
      ipcRenderer.on('workflow:schemasUpdated', handler)
      return () =>
        ipcRenderer.removeListener('workflow:schemasUpdated', handler)
    },
    onExecutionDone: (cb) => {
      const handler = () => cb()
      ipcRenderer.on('workflow:executionDone', handler)
      return () =>
        ipcRenderer.removeListener('workflow:executionDone', handler)
    },
  },
  registry: {
    listBlocks: () => ipcRenderer.invoke('registry:listBlocks'),
    registerDynamic: (manifest, code) =>
      ipcRenderer.invoke('registry:registerDynamic', manifest, code),
  },
  ai: {
    generateBlock: (desc, name, apiKey) =>
      ipcRenderer.invoke('ai:generateBlock', desc, name, apiKey),
  },
  fs: {
    selectFile: (filters) => ipcRenderer.invoke('fs:selectFile', filters),
    selectSaveFile: (filters) =>
      ipcRenderer.invoke('fs:selectSaveFile', filters),
  },
}

contextBridge.exposeInMainWorld('blockwork', api)
