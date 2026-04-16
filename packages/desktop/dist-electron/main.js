"use strict";
const electron = require("electron");
const path = require("path");
const fs = require("fs");
const dataEngine = require("@blockwork/data-engine");
const runtime = require("@blockwork/runtime");
const sdk = require("@blockwork/sdk");
const fileLoader = require("@blockwork/file-loader");
const filterTransform = require("@blockwork/filter-transform");
const sortBlock = require("@blockwork/sort");
const statistics = require("@blockwork/statistics");
function setupIpc(mainWindow) {
  const engine = new dataEngine.Engine();
  const registry = runtime.createRegistry();
  registry.register(fileLoader);
  registry.register(filterTransform);
  registry.register(sortBlock);
  registry.register(statistics);
  const store = runtime.createFrameStore();
  let currentWorkflow = null;
  const engineAPI = {
    async loadCsv(path2, maxRows) {
      return engine.loadCsv(path2, maxRows ?? void 0);
    },
    async schema(frameId) {
      return engine.schema(frameId);
    },
    async filter(fid, col, op, val) {
      return engine.filter(fid, col, op, val);
    },
    async aggregate(fid, groupBy, opsJson) {
      return engine.aggregate(fid, groupBy, opsJson);
    },
    async sort(fid, col, asc) {
      return engine.sort(fid, col, asc);
    },
    async toJsonPage(fid, offset, limit) {
      return engine.toJsonPage(fid, offset, limit);
    },
    async getColumnData(fid, col) {
      return engine.getColumnData(fid, col);
    },
    async columnNames(fid) {
      return engine.columnNames(fid);
    },
    async rowCount(fid) {
      return engine.rowCount(fid);
    },
    async dropFrame(fid) {
      return engine.dropFrame(fid);
    }
  };
  electron.ipcMain.handle(
    "engine:loadCsv",
    (_, path2, maxRows) => engineAPI.loadCsv(path2, maxRows)
  );
  electron.ipcMain.handle("engine:schema", (_, frameId) => engineAPI.schema(frameId));
  electron.ipcMain.handle(
    "engine:filter",
    (_, fid, col, op, val) => engineAPI.filter(fid, col, op, val)
  );
  electron.ipcMain.handle(
    "engine:aggregate",
    (_, fid, groupBy, opsJson) => engineAPI.aggregate(fid, groupBy, opsJson)
  );
  electron.ipcMain.handle(
    "engine:sort",
    (_, fid, col, asc) => engineAPI.sort(fid, col, asc)
  );
  electron.ipcMain.handle(
    "engine:toJsonPage",
    (_, fid, offset, limit) => engineAPI.toJsonPage(fid, offset, limit)
  );
  electron.ipcMain.handle(
    "engine:getColumnData",
    (_, fid, col) => engineAPI.getColumnData(fid, col)
  );
  electron.ipcMain.handle("engine:columnNames", (_, fid) => engineAPI.columnNames(fid));
  electron.ipcMain.handle("engine:rowCount", (_, fid) => engineAPI.rowCount(fid));
  electron.ipcMain.handle("engine:dropFrame", (_, fid) => engineAPI.dropFrame(fid));
  electron.ipcMain.handle("workflow:sync", (_, workflow) => {
    currentWorkflow = workflow;
  });
  electron.ipcMain.handle("workflow:invalidateAndExecute", async (_, nodeId) => {
    if (!currentWorkflow) return;
    const scheduler = runtime.createScheduler(currentWorkflow);
    scheduler.invalidate(nodeId);
    const plan = scheduler.getExecutionPlan();
    const schemaGraph = runtime.createSchemaGraph(currentWorkflow, registry, store);
    const schemas = schemaGraph.propagate(nodeId);
    const schemasObj = {};
    for (const [key, val] of schemas) schemasObj[key] = val;
    mainWindow.webContents.send("workflow:schemasUpdated", schemasObj);
    const executor = runtime.createExecutor(engineAPI, registry, store, currentWorkflow, scheduler);
    await executor.executePlan(plan, (nid, status) => {
      mainWindow.webContents.send("workflow:nodeStatus", { nodeId: nid, status });
    });
    mainWindow.webContents.send("workflow:executionDone");
  });
  electron.ipcMain.handle("workflow:executeAll", async () => {
    if (!currentWorkflow) return;
    const scheduler = runtime.createScheduler(currentWorkflow);
    for (const node of currentWorkflow.nodes) scheduler.invalidate(node.instanceId);
    const plan = scheduler.getExecutionPlan();
    const schemaGraph = runtime.createSchemaGraph(currentWorkflow, registry, store);
    const sourceNodes = currentWorkflow.nodes.filter(
      (n) => !currentWorkflow.connections.some((c) => c.to.nodeId === n.instanceId)
    );
    for (const src of sourceNodes) schemaGraph.propagate(src.instanceId);
    const executor = runtime.createExecutor(engineAPI, registry, store, currentWorkflow, scheduler);
    await executor.executePlan(plan, (nid, status) => {
      mainWindow.webContents.send("workflow:nodeStatus", { nodeId: nid, status });
    });
    mainWindow.webContents.send("workflow:executionDone");
  });
  electron.ipcMain.handle("workflow:getAvailableColumns", (_, nodeId, portName) => {
    if (!currentWorkflow) return [];
    const schemaGraph = runtime.createSchemaGraph(currentWorkflow, registry, store);
    return schemaGraph.getAvailableColumns(nodeId, portName);
  });
  electron.ipcMain.handle("workflow:saveWorkflow", (_, path2) => {
    if (!currentWorkflow) throw new Error("No workflow to save");
    const data = JSON.stringify({ version: "1.0", workflow: currentWorkflow }, null, 2);
    fs.writeFileSync(path2, data, "utf-8");
  });
  electron.ipcMain.handle("workflow:loadWorkflow", (_, path2) => {
    const raw = fs.readFileSync(path2, "utf-8");
    const parsed = JSON.parse(raw);
    currentWorkflow = parsed.workflow;
    return currentWorkflow;
  });
  electron.ipcMain.handle("registry:listBlocks", () => registry.listBlocks());
  electron.ipcMain.handle("registry:registerDynamic", (_, _manifest, code) => {
    const wrappedCode = `
      ${code}
      return typeof block !== 'undefined' ? block : null;
    `;
    try {
      const definition = new Function(
        "defineBlock",
        "arg",
        "port",
        wrappedCode
      )(sdk.defineBlock, sdk.arg, sdk.port);
      if (!definition)
        throw new Error("Generated code did not produce a valid block definition");
      registry.register(definition);
    } catch (err) {
      throw new Error(`Failed to register dynamic block: ${err.message}`);
    }
  });
  electron.ipcMain.handle(
    "ai:generateBlock",
    async (_, description, name, apiKey) => {
      const { SDK_TYPES_STRING } = await Promise.resolve().then(() => require("./chunks/sdk-types-string-DiPxog2p.js"));
      const systemPrompt = `You are a code generator for the Blockwork SDK.
Generate a block using the defineBlock() API.

<sdk-types>
${SDK_TYPES_STRING}
</sdk-types>

RULES:
- Use defineBlock() with arg/port builders
- Use ctx.engine methods for all data operations (filter, aggregate, sort, loadCsv)
- Call ctx.setOutput() with the result frameId
- Assign the result of defineBlock() to a variable called "block": const block = defineBlock({...})
- Only use EngineAPI methods — no raw data manipulation
- Do NOT use import/export/require — defineBlock, arg, and port are provided as globals

Respond with JSON only (no markdown, no backticks):
{ "manifest": {...}, "code": "..." }`;
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01"
        },
        body: JSON.stringify({
          model: "claude-sonnet-4-20250514",
          max_tokens: 2e3,
          system: systemPrompt,
          messages: [
            {
              role: "user",
              content: `Generate a block for: ${description}${name ? `
Block name: ${name}` : ""}`
            }
          ]
        })
      });
      if (!response.ok) {
        const text = await response.text();
        throw new Error(`AI API error: ${response.status} — ${text}`);
      }
      const data = await response.json();
      const content = data.content?.[0]?.text;
      if (!content) throw new Error("AI returned empty response");
      const parsed = JSON.parse(content);
      return { manifest: parsed.manifest, code: parsed.code };
    }
  );
  electron.ipcMain.handle(
    "fs:selectFile",
    async (_, filters) => {
      const result = await electron.dialog.showOpenDialog(mainWindow, {
        filters: filters ?? [{ name: "All Files", extensions: ["*"] }],
        properties: ["openFile"]
      });
      return result.canceled ? null : result.filePaths[0];
    }
  );
  electron.ipcMain.handle(
    "fs:selectSaveFile",
    async (_, filters) => {
      const result = await electron.dialog.showSaveDialog(mainWindow, {
        filters: filters ?? [{ name: "All Files", extensions: ["*"] }]
      });
      return result.canceled ? null : result.filePath ?? null;
    }
  );
  return () => {
    electron.ipcMain.removeHandler("engine:loadCsv");
    electron.ipcMain.removeHandler("engine:schema");
    electron.ipcMain.removeHandler("engine:filter");
    electron.ipcMain.removeHandler("engine:aggregate");
    electron.ipcMain.removeHandler("engine:sort");
    electron.ipcMain.removeHandler("engine:toJsonPage");
    electron.ipcMain.removeHandler("engine:getColumnData");
    electron.ipcMain.removeHandler("engine:columnNames");
    electron.ipcMain.removeHandler("engine:rowCount");
    electron.ipcMain.removeHandler("engine:dropFrame");
    electron.ipcMain.removeHandler("workflow:sync");
    electron.ipcMain.removeHandler("workflow:invalidateAndExecute");
    electron.ipcMain.removeHandler("workflow:executeAll");
    electron.ipcMain.removeHandler("workflow:getAvailableColumns");
    electron.ipcMain.removeHandler("workflow:saveWorkflow");
    electron.ipcMain.removeHandler("workflow:loadWorkflow");
    electron.ipcMain.removeHandler("registry:listBlocks");
    electron.ipcMain.removeHandler("registry:registerDynamic");
    electron.ipcMain.removeHandler("ai:generateBlock");
    electron.ipcMain.removeHandler("fs:selectFile");
    electron.ipcMain.removeHandler("fs:selectSaveFile");
  };
}
function createWindow() {
  const win = new electron.BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1e3,
    minHeight: 700,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    },
    backgroundColor: "#0f1117",
    titleBarStyle: "hiddenInset"
  });
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL);
    win.webContents.openDevTools();
  } else {
    win.loadFile(path.join(__dirname, "../dist/index.html"));
  }
  return win;
}
electron.app.whenReady().then(() => {
  const win = createWindow();
  const cleanup = setupIpc(win);
  electron.app.on("before-quit", cleanup);
});
electron.app.on("window-all-closed", () => {
  if (process.platform !== "darwin") electron.app.quit();
});
electron.app.on("activate", () => {
  if (electron.BrowserWindow.getAllWindows().length === 0) createWindow();
});
