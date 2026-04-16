<script setup lang="ts">
import { computed } from 'vue'
import { VueFlow, type NodeMouseEvent, type Connection as VFConn } from '@vue-flow/core'
import { Background } from '@vue-flow/background'
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import { useWorkflowStore } from '../../stores/workflow'
import BlockNode from './BlockNode.vue'

const workflowStore = useWorkflowStore()

const flowNodes = computed(() =>
  workflowStore.nodes.map((n) => ({
    id: n.instanceId,
    type: 'blockNode',
    position: n.position,
    data: { instanceId: n.instanceId, blockId: n.blockId },
    selected: workflowStore.selectedNodeId === n.instanceId,
  })),
)

const flowEdges = computed(() =>
  workflowStore.connections.map((c) => ({
    id: c.id,
    source: c.from.nodeId,
    sourceHandle: c.from.port,
    target: c.to.nodeId,
    targetHandle: c.to.port,
  })),
)

function handleConnect(conn: VFConn) {
  if (!conn.source || !conn.target || !conn.sourceHandle || !conn.targetHandle) return
  workflowStore.addConnection(
    { nodeId: conn.source, port: conn.sourceHandle },
    { nodeId: conn.target, port: conn.targetHandle },
  )
}

function handleNodeClick(e: NodeMouseEvent) {
  workflowStore.selectNode(e.node.id)
}

function handlePaneClick() {
  workflowStore.selectNode(null)
}

function handleNodeDragStop(e: NodeMouseEvent) {
  workflowStore.updatePosition(e.node.id, { x: e.node.position.x, y: e.node.position.y })
}

function handleNodesChange(changes: any[]) {
  for (const ch of changes) {
    if (ch.type === 'remove') workflowStore.removeNode(ch.id)
  }
}

function handleEdgesChange(changes: any[]) {
  for (const ch of changes) {
    if (ch.type === 'remove') workflowStore.removeConnection(ch.id)
  }
}
</script>

<template>
  <div class="canvas-wrap">
    <VueFlow
      :nodes="flowNodes"
      :edges="flowEdges"
      :fit-view-on-init="true"
      :node-types="{ blockNode: BlockNode }"
      :default-edge-options="{ animated: false, style: { stroke: 'var(--accent)', strokeWidth: 2 } }"
      @connect="handleConnect"
      @node-click="handleNodeClick"
      @pane-click="handlePaneClick"
      @node-drag-stop="handleNodeDragStop"
      @nodes-change="handleNodesChange"
      @edges-change="handleEdgesChange"
    >
      <Background pattern-color="#2a2e3e" :gap="24" />
    </VueFlow>
  </div>
</template>

<style scoped>
.canvas-wrap { width: 100%; height: 100%; background: var(--bg-primary); }
</style>

<style>
/* Global overrides for Vue Flow on dark theme */
.vue-flow__edge-path { stroke: var(--text-muted); stroke-width: 2; }
.vue-flow__edge.selected .vue-flow__edge-path { stroke: var(--accent); }
.vue-flow__controls { background: var(--bg-secondary); border: 1px solid var(--border); }
.vue-flow__controls button {
  background: var(--bg-tertiary); color: var(--text-primary);
  border-bottom: 1px solid var(--border);
}
</style>
