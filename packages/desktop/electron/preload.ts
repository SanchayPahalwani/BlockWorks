import { contextBridge, ipcRenderer } from 'electron'

contextBridge.exposeInMainWorld('blockwork', {
  engine: {
    loadCsv: (path: string, maxRows?: number) =>
      ipcRenderer.invoke('engine:loadCsv', path, maxRows),
    schema: (frameId: string) => ipcRenderer.invoke('engine:schema', frameId),
    filter: (fid: string, col: string, op: string, val: string) =>
      ipcRenderer.invoke('engine:filter', fid, col, op, val),
    aggregate: (fid: string, groupBy: string[], opsJson: string) =>
      ipcRenderer.invoke('engine:aggregate', fid, groupBy, opsJson),
    sort: (fid: string, col: string, asc: boolean) =>
      ipcRenderer.invoke('engine:sort', fid, col, asc),
    toJsonPage: (fid: string, offset: number, limit: number) =>
      ipcRenderer.invoke('engine:toJsonPage', fid, offset, limit),
    getColumnData: (fid: string, col: string) =>
      ipcRenderer.invoke('engine:getColumnData', fid, col),
    columnNames: (fid: string) => ipcRenderer.invoke('engine:columnNames', fid),
    rowCount: (fid: string) => ipcRenderer.invoke('engine:rowCount', fid),
    dropFrame: (fid: string) => ipcRenderer.invoke('engine:dropFrame', fid),
  },
  workflow: {
    sync: (workflow: any) => ipcRenderer.invoke('workflow:sync', workflow),
    invalidateAndExecute: (nodeId: string) =>
      ipcRenderer.invoke('workflow:invalidateAndExecute', nodeId),
    executeAll: () => ipcRenderer.invoke('workflow:executeAll'),
    getAvailableColumns: (nodeId: string, port: string) =>
      ipcRenderer.invoke('workflow:getAvailableColumns', nodeId, port),
    saveWorkflow: (path: string) => ipcRenderer.invoke('workflow:saveWorkflow', path),
    loadWorkflow: (path: string) => ipcRenderer.invoke('workflow:loadWorkflow', path),
    onNodeStatus: (cb: (event: any) => void) => {
      const handler = (_event: any, data: any) => cb(data)
      ipcRenderer.on('workflow:nodeStatus', handler)
      return () => ipcRenderer.removeListener('workflow:nodeStatus', handler)
    },
    onSchemasUpdated: (cb: (schemas: any) => void) => {
      const handler = (_event: any, data: any) => cb(data)
      ipcRenderer.on('workflow:schemasUpdated', handler)
      return () => ipcRenderer.removeListener('workflow:schemasUpdated', handler)
    },
    onExecutionDone: (cb: () => void) => {
      const handler = () => cb()
      ipcRenderer.on('workflow:executionDone', handler)
      return () => ipcRenderer.removeListener('workflow:executionDone', handler)
    },
  },
  registry: {
    listBlocks: () => ipcRenderer.invoke('registry:listBlocks'),
    registerDynamic: (manifest: any, code: string) =>
      ipcRenderer.invoke('registry:registerDynamic', manifest, code),
  },
  ai: {
    generateBlock: (desc: string, name: string | undefined, apiKey: string) =>
      ipcRenderer.invoke('ai:generateBlock', desc, name, apiKey),
  },
  fs: {
    selectFile: (filters?: any[]) => ipcRenderer.invoke('fs:selectFile', filters),
    selectSaveFile: (filters?: any[]) => ipcRenderer.invoke('fs:selectSaveFile', filters),
  },
})
