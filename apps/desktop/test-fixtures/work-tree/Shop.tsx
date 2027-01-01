// A shop's project as one list of work, three levels deep, for looking at the tree whole.
import { ToastProvider } from '../../src/components/ui/ToastProvider'
import { byImportance, withBranch } from '../../src/mexerica/work-tree/tree'
import { WorkList } from '../../src/mexerica/work-tree/WorkList'

import { FACES, SAMPLES } from './samples'

import type { AgentConversation } from '../../src/api/agent-types'
import type { WorkNode, WorkSubject } from '../../src/mexerica/work-tree/tree'

type Subject = WorkSubject & Partial<AgentConversation>
const SHORT = new Set(['frete', 'fr1', 'fr2', 'fr2a', 'fr2b', 'fr3', 'trocas', 'busca'])

function nodesOf(samples: typeof SAMPLES, parentId = '', depth = 1): WorkNode<Subject>[] {
  return samples
    .filter(([, parent]) => parent === parentId)
    .toSorted((a, b) => (a[5] || Infinity) - (b[5] || Infinity))
    .map(([id, , title, state, agent, minutes, more]) => {
      const below = nodesOf(samples, id, depth + 1)
      const askedAt = new Date(Date.now() - minutes * 60_000).toISOString()
      const node: WorkNode<Subject> = {
        conversation: {
          sessionId: id,
          title,
          lastActiveAt: askedAt,
          agentRuntime: 'claude-code',
          isOwner: true,
          ...(more?.question && {
            inputRequests: [
              {
                id: `${id}-question`,
                category: 'preference',
                question: more.question,
                options: more.options,
                askedAt,
                status: 'open',
              },
            ],
          }),
        },
        state,
        depth,
        ...(parentId && { parentId }),
        face: { id: agent, name: agent, avatar: FACES[agent] },
        ...(more?.note && { note: more.note }),
      }

      return { node: withBranch(node, below), below }
    })
    .sort((a, b) => byImportance(a.node, b.node))
    .flatMap(({ node, below }) => [node, ...below])
}

export function Shop({ long, width }: { long: boolean; width: number }) {
  return (
    <ToastProvider>
      <main className="h-screen bg-surface-sheet text-main">
        <div style={{ width }} className="flex h-full flex-col border-e border-line-control">
          <WorkList
            nodes={nodesOf(long ? SAMPLES : SAMPLES.filter(([id]) => SHORT.has(id)))}
            label="Trabalhos do projeto"
            scope={{ userId: 'sample', teamId: 'sample', workId: 'shop' }}
            onOpen={(sessionId) => console.info('open', sessionId)}
          />
        </div>
      </main>
    </ToastProvider>
  )
}
