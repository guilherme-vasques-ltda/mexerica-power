import { useState } from 'react'

import { api } from '../../api'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { waitingInputRequests } from '../../lib/agentInputRequests'
import { useAnsweredOnDevice } from '../../views/inbox/useInbox'
import { confirmedSend, replyFailure } from '../confirmed-send/confirmedSend'

import { LazyWorkQuestion } from './LazyWorkQuestion'
import { StopBranch } from './StopBranch'

import type { WorkTreeActions } from './actions'
import type { WorkNode, WorkSubject } from './tree'
import type { AgentConversation } from '../../api/agent-types'

type Node = WorkNode<WorkSubject & Partial<AgentConversation>>

/** The person's own turn that can be cut: one going on, or held by an approval. */
const stoppable = ({ conversation, state }: Node) =>
  Boolean(conversation.isOwner) &&
  (state === 'running' || (state === 'waiting' && waitingInputRequests(conversation).length === 0))

/** This node and everything under it. */
function branchOf(nodes: readonly Node[], sessionId: string): Node[] {
  const inside = new Set([sessionId])

  // Parents come before their children.
  return nodes.filter(({ conversation, parentId }) => {
    if (conversation.sessionId !== sessionId && !inside.has(parentId ?? '')) return false
    inside.add(conversation.sessionId)

    return true
  })
}

/** Answer, stop and try again from the tree itself. */
export function useWorkTreeActions({
  teamId,
  nodes,
  onOpen,
  onActed,
}: {
  teamId: string
  nodes: readonly Node[]
  onOpen: (sessionId: string) => void
  /** The person acted on this row: what is open above it should stay so. */
  onActed: (sessionId: string) => void
}): WorkTreeActions {
  const [open, setOpen] = useState<{ sessionId: string; kind: 'answer' | 'stop' }>()
  const answered = useAnsweredOnDevice()
  const askedBy = (conversation: Node['conversation']) =>
    waitingInputRequests(conversation).find(({ id }) => !answered.has(id))
  const close = () => setOpen(undefined)

  const send = (targets: readonly Node[], text: string) => {
    for (const { conversation } of targets) {
      onActed(conversation.sessionId)
      confirmedSend(teamId, conversation.sessionId, text).catch((error: unknown) =>
        toast.error(t('Could not send the message'), replyFailure(error)),
      )
    }
  }
  const resume = (targets: readonly Node[]) => send(targets, t('Continue from where you stopped.'))

  const stop = async (targets: readonly Node[]) => {
    close()
    for (const { conversation } of targets) onActed(conversation.sessionId)
    const answers = await Promise.allSettled(
      targets.map(({ conversation }) => api.agentCancelRuntime(conversation.sessionId, teamId)),
    )
    const stopped = targets.filter((_, index) => answers[index]?.status === 'fulfilled')

    if (stopped.length < targets.length)
      toast.error(t('Could not stop the task. It may still be working.'))
    if (stopped.length === 0) return
    toast.success(
      stopped.length === 1
        ? t('Task stopped.')
        : t('{count} tasks stopped.', { count: stopped.length }),
      undefined,
      { action: { label: t('Continue'), onClick: () => resume(stopped) }, dedupe: false },
    )
  }
  const stoppableIn = (sessionId: string) => branchOf(nodes, sessionId).filter(stoppable)

  return {
    question: ({ conversation }) => askedBy(conversation)?.question,
    canStop: ({ conversation, finished }) =>
      !finished && stoppableIn(conversation.sessionId).length > 0,
    canResume: ({ conversation }: Node) => Boolean(conversation.isOwner) && !conversation.readOnly,
    // What was asked may be over by itself: the work ended, or was stopped or answered elsewhere.
    busy: ({ conversation }) =>
      open?.sessionId === conversation.sessionId &&
      (open.kind === 'stop'
        ? stoppableIn(conversation.sessionId).length > 0
        : Boolean(askedBy(conversation))),
    onReply: ({ conversation }) => {
      const { sessionId } = conversation

      // An approval is given in the conversation, beside what it would run.
      if (!askedBy(conversation)) return onOpen(sessionId)
      onActed(sessionId)
      setOpen({ sessionId, kind: 'answer' })
    },
    onRetry: (row) =>
      send(
        [row],
        t(
          'Try again. First check what was already done, and do not repeat anything already sent or published.',
        ),
      ),
    onResume: (row) => resume([row]),
    onStop: ({ conversation, hasChildren }) => {
      const { sessionId } = conversation

      if (hasChildren) setOpen({ sessionId, kind: 'stop' })
      else void stop(stoppableIn(sessionId))
    },
    below: ({ conversation }) => {
      const { sessionId } = conversation

      if (open?.sessionId !== sessionId) return null
      if (open.kind === 'stop') {
        const targets = stoppableIn(sessionId)

        return targets.length > 0 ? (
          <StopBranch running={targets.length} onStop={() => void stop(targets)} onCancel={close} />
        ) : null
      }
      const inputRequest = askedBy(conversation)

      return inputRequest ? (
        <LazyWorkQuestion
          teamId={teamId}
          conversation={conversation as AgentConversation}
          inputRequest={inputRequest}
          onClose={close}
        />
      ) : null
    },
  }
}
