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
