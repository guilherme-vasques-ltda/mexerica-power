import { filterSubAgents } from '../../components/agent/summary/chatSummaryModel.ts'

import { workStatusOf } from './workStatus.ts'

import type { WorkStatus } from './workStatus.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { SubAgentsFilter } from '../../lib/chatSummaryPanel.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/** As far down as the server follows a conversation's parents. */
export const MAX_TREE_DEPTH = 10

/** What a folded branch says about itself, most important first. */
const URGENCY = ['waiting', 'failed', 'running'] as const

export type Urgent = (typeof URGENCY)[number]

export type WorkNode = {
  conversation: AgentConversation
  state: WorkStatus
  /** 1 for what the open work started. */
  depth?: number
  parentId?: string
  /** The most important status anywhere under this node. */
  inside?: Urgent
}

export type WorkRow = WorkNode & {
  depth: number
  hasChildren: boolean
  expanded: boolean
  setSize: number
  position: number
}

function childrenByParent(conversations: readonly AgentConversation[]) {
  const seen = new Set<string>()
  const children = new Map<string, AgentConversation[]>()

  for (const conversation of conversations) {
    const { sessionId, parentSessionId } = conversation

    if (seen.has(sessionId)) continue
    seen.add(sessionId)
    if (!parentSessionId) continue
    const siblings = children.get(parentSessionId)

    if (siblings) siblings.push(conversation)
    else children.set(parentSessionId, [conversation])
  }

  return children
}

const mostUrgent = (states: (WorkStatus | undefined)[]) =>
  URGENCY.find((state) => states.includes(state))

/**
 * Everything under `rootId`, each once, parents before children. A branch waiting for the
 * viewer comes first, then activity order with finished ones last. A conversation whose chain
 * to the root is not listed is absent.
 */
export function buildWorkTree(
  rootId: string,
  conversations: readonly AgentConversation[],
  runtimeStates: ReadonlyMap<string, RuntimeExecution>,
): WorkNode[] {
  const children = childrenByParent(conversations)
  const visited = new Set([rootId])

  const visit = (parentId: string, depth: number): WorkNode[] => {
    const siblings = (children.get(parentId) ?? [])
      .filter(({ sessionId }) => !visited.has(sessionId))
      .sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))
      .map((conversation) => ({
        conversation,
        state: workStatusOf(conversation, runtimeStates.get(conversation.sessionId)),
        depth,
        parentId,
      }))

    for (const { conversation } of siblings) visited.add(conversation.sessionId)

    return filterSubAgents(siblings, 'all')
      .map((sibling) => {
        const { conversation } = sibling as (typeof siblings)[number]
        const below = depth < MAX_TREE_DEPTH ? visit(conversation.sessionId, depth + 1) : []
        const inside = mostUrgent(below.flatMap((kid) => [kid.state, kid.inside]))

        return { node: { ...sibling, inside } as WorkNode, below }
      })
      .sort((a, b) => Number(asksViewer(b.node)) - Number(asksViewer(a.node)))
      .flatMap(({ node, below }) => [node, ...below])
  }

  return visit(rootId, 1)
}

/** It is, or holds, something waiting for the viewer. */
export const asksViewer = ({ state, inside }: Pick<WorkNode, 'state' | 'inside'>) =>
  state === 'waiting' || inside === 'waiting'

/** The rows to draw: what the filter matches with the branches above it, minus folded ones. */
export function visibleRows(
  nodes: readonly WorkNode[],
  filter: SubAgentsFilter,
  collapsed: ReadonlySet<string>,
): WorkRow[] {
  const byId = new Map(nodes.map((node) => [node.conversation.sessionId, node]))
  const included = new Set<string>()
  const parents = new Set<string>()

  for (const match of filterSubAgents([...nodes], filter)) {
    let node: WorkNode | undefined = match as WorkNode

    while (node && !included.has(node.conversation.sessionId)) {
      included.add(node.conversation.sessionId)
      if (node.parentId) parents.add(node.parentId)
      node = node.parentId ? byId.get(node.parentId) : undefined
    }
  }

  const sizes = new Map<string | undefined, number>()
  const hidden = new Set<string>()
  const rows: WorkRow[] = []

  for (const node of nodes) {
    const { sessionId } = node.conversation

    if (!included.has(sessionId)) continue
    const position = (sizes.get(node.parentId) ?? 0) + 1

    sizes.set(node.parentId, position)
    if (node.parentId && (hidden.has(node.parentId) || collapsed.has(node.parentId))) {
      hidden.add(sessionId)
      continue
    }
    const hasChildren = parents.has(sessionId)

    rows.push({
      ...node,
      depth: node.depth ?? 1,
      hasChildren,
      expanded: hasChildren && !collapsed.has(sessionId),
      setSize: 0,
      position,
    })
  }

  return rows.map((row) => ({ ...row, setSize: sizes.get(row.parentId) ?? 1 }))
}
