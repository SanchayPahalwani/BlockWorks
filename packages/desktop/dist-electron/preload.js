"use strict";
const electron = require("electron");
electron.contextBridge.exposeInMainWorld("blockwork", {
  engine: {
    loadCsv: (path, maxRows) => electron.ipcRenderer.invoke("engine:loadCsv", path, maxRows),
    schema: (frameId) => electron.ipcRenderer.invoke("engine:schema", frameId),
    filter: (fid, col, op, val) => electron.ipcRenderer.invoke("engine:filter", fid, col, op, val),
    aggregate: (fid, groupBy, opsJson) => electron.ipcRenderer.invoke("engine:aggregate", fid, groupBy, opsJson),
    sort: (fid, col, asc) => electron.ipcRenderer.invoke("engine:sort", fid, col, asc),
    toJsonPage: (fid, offset, limit) => electron.ipcRenderer.invoke("engine:toJsonPage", fid, offset, limit),
    getColumnData: (fid, col) => electron.ipcRenderer.invoke("engine:getColumnData", fid, col),
    columnNames: (fid) => electron.ipcRenderer.invoke("engine:columnNames", fid),
    rowCount: (fid) => electron.ipcRenderer.invoke("engine:rowCount", fid),
    dropFrame: (fid) => electron.ipcRenderer.invoke("engine:dropFrame", fid)
  },
  workflow: {
    sync: (workflow) => electron.ipcRenderer.invoke("workflow:sync", workflow),
    invalidateAndExecute: (nodeId) => electron.ipcRenderer.invoke("workflow:invalidateAndExecute", nodeId),
    executeAll: () => electron.ipcRenderer.invoke("workflow:executeAll"),
    getAvailableColumns: (nodeId, port) => electron.ipcRenderer.invoke("workflow:getAvailableColumns", nodeId, port),
    saveWorkflow: (path) => electron.ipcRenderer.invoke("workflow:saveWorkflow", path),
    loadWorkflow: (path) => electron.ipcRenderer.invoke("workflow:loadWorkflow", path),
    onNodeStatus: (cb) => {
      const handler = (_event, data) => cb(data);
      electron.ipcRenderer.on("workflow:nodeStatus", handler);
      return () => electron.ipcRenderer.removeListener("workflow:nodeStatus", handler);
    },
    onSchemasUpdated: (cb) => {
      const handler = (_event, data) => cb(data);
      electron.ipcRenderer.on("workflow:schemasUpdated", handler);
      return () => electron.ipcRenderer.removeListener("workflow:schemasUpdated", handler);
    },
    onExecutionDone: (cb) => {
      const handler = () => cb();
      electron.ipcRenderer.on("workflow:executionDone", handler);
      return () => electron.ipcRenderer.removeListener("workflow:executionDone", handler);
    }
  },
  registry: {
    listBlocks: () => electron.ipcRenderer.invoke("registry:listBlocks"),
    registerDynamic: (manifest, code) => electron.ipcRenderer.invoke("registry:registerDynamic", manifest, code)
  },
  ai: {
    generateBlock: (desc, name, apiKey) => electron.ipcRenderer.invoke("ai:generateBlock", desc, name, apiKey)
  },
  fs: {
    selectFile: (filters) => electron.ipcRenderer.invoke("fs:selectFile", filters),
    selectSaveFile: (filters) => electron.ipcRenderer.invoke("fs:selectSaveFile", filters)
  }
});
