import { watch, onUnmounted } from 'vue'
import { useWorkflowStore } from '../stores/workflow'
import { useEngineStore } from '../stores/engine'
import { useDebounceFn } from '@vueuse/core'

export function useWorkflowSync() {
  const workflowStore = useWorkflowStore()
  const engineStore = useEngineStore()

  // Debounced sync of full workflow state to main process (100ms)
  const syncDebounced = useDebounceFn(() => {
    window.blockwork.workflow.sync(workflowStore.toWorkflow())
  }, 100)

  // Watch nodes/connections → debounced sync
  watch(
    () => [workflowStore.nodes, workflowStore.connections],
    () => { syncDebounced() },
    { deep: true },
  )

  // Debounced invalidate+execute per nodeId (300ms)
  // We need a per-node debounce; use a Map of debounced functions
  const execDebouncers = new Map<string, ReturnType<typeof useDebounceFn>>()
  function scheduleExecute(nodeId: string) {
    if (!execDebouncers.has(nodeId)) {
      execDebouncers.set(
        nodeId,
        useDebounceFn(() => {
          window.blockwork.workflow.invalidateAndExecute(nodeId)
        }, 300),
      )
    }
    execDebouncers.get(nodeId)!()
  }

  // Watch each node's args (deep) → schedule execute for that node
  watch(
    () =>
      workflowStore.nodes.map((n) => ({
        id: n.instanceId,
        argsKey: JSON.stringify(n.args),
      })),
    (curr, prev) => {
      // Find nodes whose argsKey changed
      const prevMap = new Map((prev ?? []).map((p) => [p.id, p.argsKey]))
      for (const c of curr) {
        if (prevMap.get(c.id) !== c.argsKey) scheduleExecute(c.id)
      }
    },
    { deep: true },
  )

  // Watch connection IDs → schedule execute for the downstream node when an edge is added.
  // Pairs with the args watcher: dropping an edge from upstream → downstream fires execution
  // on its own, without requiring the user to also change an arg. Reuses the per-node 300ms
  // debounce, so concurrent triggers (e.g. edge-add while args change) collapse.
  const knownConnectionIds = new Set<string>()
  watch(
    () => workflowStore.connections.map((c) => c.id),
    (curr) => {
      for (const c of workflowStore.connections) {
        if (!knownConnectionIds.has(c.id)) {
          knownConnectionIds.add(c.id)
          scheduleExecute(c.to.nodeId)
        }
      }
      const currIds = new Set(curr)
      for (const id of [...knownConnectionIds]) {
        if (!currIds.has(id)) knownConnectionIds.delete(id)
      }
    },
  )

  // Receive node status events
  const unsubStatus = window.blockwork.workflow.onNodeStatus(({ nodeId, status }) => {
    workflowStore.setNodeStatus(nodeId, status)
  })

  // Receive schema updates
  const unsubSchemas = window.blockwork.workflow.onSchemasUpdated((schemas) => {
    workflowStore.setOutputSchemas(schemas)
  })

  // On execution done, refresh output panel for selected node (if it has a completed status with an output frame)
  const unsubDone = window.blockwork.workflow.onExecutionDone(() => {
    const nid = workflowStore.selectedNodeId
    if (!nid) return
    const status = workflowStore.nodeStatuses.get(nid)
    if (status && status.state === 'completed') {
      const firstFrameId = Object.values(status.outputFrameIds)[0]
      if (firstFrameId) {
        engineStore.fetchOutputPage(firstFrameId, 0, 100)
      }
    }
  })

  onUnmounted(() => {
    unsubStatus()
    unsubSchemas()
    unsubDone()
  })
}
