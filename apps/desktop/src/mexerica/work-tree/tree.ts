import { filterSubAgents } from '../../components/agent/summary/chatSummaryModel.ts'

import { workStatusOf } from './workStatus.ts'

import type { PartStatus } from '../delegation-card/delegation.ts'
import type { AgentConversation } from '../../api/agent-types.ts'
import type { SubAgentsFilter } from '../../lib/chatSummaryPanel.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/** As far down as the server follows a conversation's parents. */
export const MAX_TREE_DEPTH = 10

/** What a folded branch says about itself, most important first. */
const URGENCY = ['waiting', 'failed', 'running'] as const

export type Urgent = (typeof URGENCY)[number]

/**
 * Most important first: what asks for the person, what went wrong, what is going on, and what is
 * over at the end. Siblings follow it, and so does the slice that stands for a branch.
 */
export const WORK_ORDER: readonly PartStatus[] = [
  'waiting',
  'failed',
  'blocked',
  'running',
  'review',
  'paused',
  'queued',
  'unconfirmed',
  'stopped',
  'skipped',
  'done',
]

/** What a row draws. A conversation is one; a request, or work kept elsewhere, needs only this. */
export type WorkSubject = Pick<AgentConversation, 'sessionId' | 'lastActiveAt'> &
  Partial<
    Pick<
      AgentConversation,
      | 'title'
      | 'firstMessage'
      | 'avatar'
      | 'avatarBackground'
      | 'agentRuntime'
      | 'runtimeLabel'
      | 'workExecution'
      | 'isOwner'
    >
  >

/** Who does the work, when it is not the row's own conversation. */
export type WorkFace = { id: string; name: string; avatar?: string; avatarBackground?: string }

export type WorkNode<Subject extends WorkSubject = AgentConversation> = {
  conversation: Subject
  state: PartStatus
  /** 1 for what the open work started. */
  depth?: number
  parentId?: string
  /** The most important status anywhere under this node. */
  inside?: Urgent
  /** The statuses at the ends of this branch, or its own when nothing is under it. */
  ends?: PartStatus[]
  face?: WorkFace
  /** The project it belongs to, named only where several are listed together. */
  project?: string
  /** What it is doing or why it stopped, in words that came with it. */
  note?: string
  /** How many finished siblings this row stands for. */
  finished?: number
}

export type WorkRow<Subject extends WorkSubject = WorkSubject> = WorkNode<Subject> & {
  depth: number
  hasChildren: boolean
  expanded: boolean
  setSize: number
  position: number
  /** Listed only for what is under it: it does not match what the person looks for. */
  onTheWay?: boolean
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

const mostUrgent = (states: (PartStatus | undefined)[]) =>
  URGENCY.find((state) => states.includes(state))

type Ranked = Pick<WorkNode, 'state' | 'inside'>

const rankOf = ({ state, inside }: Ranked) =>
  Math.min(WORK_ORDER.indexOf(state), inside ? WORK_ORDER.indexOf(inside) : WORK_ORDER.length)

/** Siblings by what matters most in each branch; equals keep the order they came in. */
export const byImportance = (a: Ranked, b: Ranked) => rankOf(a) - rankOf(b)

/** A node over what is under it: what its branch holds, and the slices that show it. */
export function withBranch<Node extends WorkNode<WorkSubject>>(node: Node, below: Node[]): Node {
  const direct = below.filter(({ parentId }) => parentId === node.conversation.sessionId)
  const ends = direct.flatMap(({ ends: under, state }) => under ?? [state])
  // Work that asks or failed counts by itself, and so does what still runs after all it handed on.
  const own =
    ends.length === 0 ||
    node.state === 'waiting' ||
    node.state === 'failed' ||
    (node.state === 'running' && !ends.includes('running'))

  return {
    ...node,
    inside: mostUrgent(below.flatMap((kid) => [kid.state, kid.inside])),
    ends: own ? [node.state, ...ends] : ends,
  }
}

/** Everything under `rootId`, each once, parents before children, siblings by importance. */
export function growTree<Subject extends WorkSubject>(
  rootId: string,
  children: ReadonlyMap<string, readonly Subject[]>,
  nodeOf: (subject: Subject) => Omit<WorkNode<Subject>, 'conversation' | 'depth' | 'parentId'>,
): WorkNode<Subject>[] {
  const visited = new Set([rootId])

  const visit = (parentId: string, depth: number): WorkNode<Subject>[] => {
    const siblings = (children.get(parentId) ?? [])
      .filter(({ sessionId }) => !visited.has(sessionId))
      .toSorted((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt))

    for (const { sessionId } of siblings) visited.add(sessionId)

    return siblings
      .map((conversation) => {
        const below = depth < MAX_TREE_DEPTH ? visit(conversation.sessionId, depth + 1) : []
        const node = { conversation, ...nodeOf(conversation), depth, parentId }

        return { node: withBranch<WorkNode<Subject>>(node, below), below }
      })
      .sort((a, b) => byImportance(a.node, b.node))
      .flatMap(({ node, below }) => [node, ...below])
  }

  return visit(rootId, 1)
}

/** The tree under one conversation. One whose chain to the root is not listed is absent. */
export function buildWorkTree(
  rootId: string,
  conversations: readonly AgentConversation[],
  runtimeStates: ReadonlyMap<string, RuntimeExecution>,
): WorkNode[] {
  return growTree(rootId, childrenByParent(conversations), (conversation) => ({
    state: workStatusOf(conversation, runtimeStates.get(conversation.sessionId)),
  }))
}

/** It is, or holds, something waiting for the viewer. */
export const asksViewer = ({ state, inside }: Ranked) => state === 'waiting' || inside === 'waiting'

/** The rows to draw: what the filter matches with the branches above it, minus folded ones. */
export function visibleRows(
  nodes: readonly WorkNode[],
  filter: SubAgentsFilter,
  collapsed: ReadonlySet<string>,
): WorkRow<AgentConversation>[] {
  const matching = new Set(
    filterSubAgents(nodes, filter).map(({ conversation }) => conversation.sessionId),
  )

  return rowsOf(nodes, ({ conversation }) => matching.has(conversation.sessionId), collapsed)
}

export function rowsOf<Subject extends WorkSubject>(
  nodes: readonly WorkNode<Subject>[],
  matches: (node: WorkNode<Subject>) => boolean,
  collapsed: ReadonlySet<string>,
): WorkRow<Subject>[] {
  const byId = new Map(nodes.map((node) => [node.conversation.sessionId, node]))
  const included = new Set<string>()
  const parents = new Set<string>()

  for (const match of nodes.filter(matches)) {
    let node: WorkNode<Subject> | undefined = match

    while (node && !included.has(node.conversation.sessionId)) {
      included.add(node.conversation.sessionId)
      if (node.parentId) parents.add(node.parentId)
      node = node.parentId ? byId.get(node.parentId) : undefined
    }
  }

  const sizes = new Map<string | undefined, number>()
  const hidden = new Set<string>()
  const rows: WorkRow<Subject>[] = []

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
      ...(!matches(node) && { onTheWay: true }),
    })
  }

  return rows.map((row) => ({ ...row, setSize: sizes.get(row.parentId) ?? 1 }))
}
