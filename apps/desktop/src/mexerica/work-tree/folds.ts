// Which branches of a long tree start open, and the finished work each one keeps folded away.
import type { WorkTreeView } from './memory.ts'
import type { WorkNode, WorkSubject } from './tree.ts'

type Node = WorkNode<WorkSubject>

const FINISHED = 'done:'

/** The row that stands for the finished work under `parentId`, or at the top. */
export const finishedId = (parentId = '') => `${FINISHED}${parentId}`

const isOver = ({ state, ends = [] }: Node) =>
  state === 'done' && ends.every((status) => status === 'done')

/**
 * Finished siblings behind one row that counts them, wherever something else is still open beside
 * them. At the top they always go behind it. Expects them last among their siblings.
 */
export function gatherFinished<Tree extends Node>(nodes: readonly Tree[]): (Tree | Node)[] {
  const siblings = Map.groupBy(nodes, ({ parentId }) => parentId ?? '')
  const gathered = new Map<string, number>()

  for (const [parentId, group] of siblings) {
    const over = group.filter(isOver).length

    if (over > 0 && (over < group.length || parentId === '')) gathered.set(parentId, over)
  }

  const placed = new Set<string>()

  return nodes.flatMap((node) => {
    const parentId = node.parentId ?? ''
    const finished = gathered.get(parentId)

    if (!finished || !isOver(node)) return [node]
    const moved = { ...node, parentId: finishedId(parentId) }

    if (placed.has(parentId)) return [moved]
    placed.add(parentId)
    const { depth, parentId: above } = node
    const row: Node = {
      conversation: { sessionId: finishedId(parentId), lastActiveAt: '' },
      state: 'done',
      depth,
      parentId: above,
      finished,
    }

    return [row, moved]
  })
}

/** Folded, except the way to what asks for the person or failed, and what they opened. */
export function quietFolds(
  nodes: readonly Node[],
  { collapsed, expanded }: Pick<WorkTreeView, 'collapsed' | 'expanded'>,
): Set<string> {
  const folded = new Set<string>()

  for (const { conversation, inside, finished } of nodes) {
    const { sessionId } = conversation
    const calls = !finished && (inside === 'waiting' || inside === 'failed')

    if (collapsed.has(sessionId) || (!calls && !expanded?.has(sessionId))) folded.add(sessionId)
  }

  return folded
}

/** The branches above a row, which open for the one being read and stay so once acted on. */
export function above(nodes: readonly Node[], sessionId: string | undefined): string[] {
  const parents = new Map(nodes.map((node) => [node.conversation.sessionId, node.parentId]))
  const path: string[] = []

  for (let id = sessionId && parents.get(sessionId); id; id = parents.get(id)) path.push(id)

  return path
}
