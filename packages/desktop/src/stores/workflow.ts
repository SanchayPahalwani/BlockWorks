import { ref } from 'vue'
import { defineStore } from 'pinia'
import { nanoid } from 'nanoid'
import type { WorkflowNode, Connection, Workflow } from '@blockwork/sdk'
import type { NodeStatus, FrameSchema } from '@blockwork/sdk'

export const useWorkflowStore = defineStore('workflow', () => {
  // State
  const nodes = ref<WorkflowNode[]>([])
  const connections = ref<Connection[]>([])
  const nodeStatuses = ref<Map<string, NodeStatus>>(new Map())
  const outputSchemas = ref<Record<string, Record<string, FrameSchema | null>>>({})
  const selectedNodeId = ref<string | null>(null)
  const workflowId = ref<string>(nanoid())
  const workflowName = ref<string>('Untitled Workflow')

  // Actions
  function addNode(blockId: string, position: { x: number; y: number }): string {
    const instanceId = nanoid()
    nodes.value.push({ instanceId, blockId, args: {}, position })
    return instanceId
  }

  function removeNode(nodeId: string): void {
    nodes.value = nodes.value.filter((n) => n.instanceId !== nodeId)
    connections.value = connections.value.filter(
      (c) => c.from.nodeId !== nodeId && c.to.nodeId !== nodeId,
    )
    const newStatuses = new Map(nodeStatuses.value)
    newStatuses.delete(nodeId)
    nodeStatuses.value = newStatuses
    const { [nodeId]: _removed, ...rest } = outputSchemas.value
    outputSchemas.value = rest
    if (selectedNodeId.value === nodeId) selectedNodeId.value = null
  }

  function updateArgs(nodeId: string, args: Record<string, unknown>): void {
    nodes.value = nodes.value.map((n) =>
      n.instanceId === nodeId ? { ...n, args: { ...args } } : n,
    )
  }

  function updatePosition(nodeId: string, position: { x: number; y: number }): void {
    nodes.value = nodes.value.map((n) =>
      n.instanceId === nodeId ? { ...n, position } : n,
    )
  }

  function addConnection(
    from: { nodeId: string; port: string },
    to: { nodeId: string; port: string },
  ): string {
    const id = nanoid()
    connections.value.push({ id, from, to })
    return id
  }

  function removeConnection(connectionId: string): void {
    connections.value = connections.value.filter((c) => c.id !== connectionId)
  }

  function selectNode(nodeId: string | null): void {
    selectedNodeId.value = nodeId
  }

  function setNodeStatus(nodeId: string, status: NodeStatus): void {
    const newStatuses = new Map(nodeStatuses.value)
    newStatuses.set(nodeId, status)
    nodeStatuses.value = newStatuses
  }

  function setOutputSchemas(schemas: Record<string, Record<string, FrameSchema | null>>): void {
    outputSchemas.value = { ...outputSchemas.value, ...schemas }
  }

  function toWorkflow(): Workflow {
    return JSON.parse(
      JSON.stringify({
        id: workflowId.value,
        name: workflowName.value,
        nodes: nodes.value,
        connections: connections.value,
      }),
    )
  }

  async function saveWorkflow() {
    const path = await window.blockwork.fs.selectSaveFile([
      { name: 'Blockwork Workflow', extensions: ['blockwork', 'json'] },
    ])
    if (!path) return
    // Ensure main process has current workflow state (the sync composable debounces;
    // call sync directly here to ensure we save the latest state)
    await window.blockwork.workflow.sync(toWorkflow())
    await window.blockwork.workflow.saveWorkflow(path)
  }

  async function loadWorkflow() {
    const path = await window.blockwork.fs.selectFile([
      { name: 'Blockwork Workflow', extensions: ['blockwork', 'json'] },
    ])
    if (!path) return
    const workflow = await window.blockwork.workflow.loadWorkflow(path)
    // Replace store state with loaded workflow (use mutable copies because stored refs hold arrays)
    nodes.value = [...workflow.nodes]
    connections.value = [...workflow.connections]
    // Clear statuses and schemas — they'll repopulate on execute
    nodeStatuses.value = new Map()
    outputSchemas.value = {}
    selectedNodeId.value = null
    workflowId.value = workflow.id
    workflowName.value = workflow.name
  }

  return {
    nodes,
    connections,
    nodeStatuses,
    outputSchemas,
    selectedNodeId,
    workflowId,
    workflowName,
    addNode,
    removeNode,
    updateArgs,
    updatePosition,
    addConnection,
    removeConnection,
    selectNode,
    setNodeStatus,
    setOutputSchemas,
    toWorkflow,
    saveWorkflow,
    loadWorkflow,
  }
})
