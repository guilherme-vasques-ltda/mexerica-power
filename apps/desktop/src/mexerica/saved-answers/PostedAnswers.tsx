// An Agent's private chat shows posts, not the cards and steps of a job: here a kept answer is
// offered under the person's own reply, and told above the Agent's post that used it.
import { Inbox } from 'lucide-react'
import { useMemo } from 'react'

import { api } from '../../api'
import {
  CardConversationContext,
  ConnectCardContext,
} from '../../components/agent/panel/connectCardContext'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useTeamMembers } from '../../lib/bindingAccess'

import { KeepAnswer } from './KeepAnswer'
import { SavedAnswerLine } from './SavedAnswerLine'

import type { UsedSavedAnswer } from '../../../shared/mexerica/saved-answers'
import type { AgentMessageMetadata } from '../../api/agent-types'

const DAY_MS = 86_400_000
const recent = (at: number) => Date.now() - at < DAY_MS

/**
 * Under an answer given to a card: that it was given in the Inbox, and keeping it. Only a recent
 * one is offered, so opening a long chat does not ask the server about each.
 */
export function AnsweredPost({
  teamId,
  metadata: { requestId },
  mine,
  text,
  at,
  inInbox,
}: {
  teamId: string
  metadata: AgentMessageMetadata
  mine: boolean
  text: string
  at: number
  inInbox: boolean | undefined
}) {
  return (
    <>
      {inInbox && (
        <span className="flex items-center gap-1 px-1 text-[11px] leading-4 text-tertiary">
          <Inbox size={11} aria-hidden />
          {t('Answered in Inbox')}
        </span>
      )}
      {mine && requestId && recent(at) && (
        <KeepAnswer
          teamId={teamId}
          requestId={requestId}
          answer={text}
          className="max-w-[455px] px-1"
        />
      )}
    </>
  )
}

export function PostedSavedAnswers({
  teamId,
  channelId,
  metadata: { sender, usedAnswers },
}: {
  teamId: string
  channelId: string
  metadata: AgentMessageMetadata
}) {
  return usedAnswers ? (
    <Used teamId={teamId} channelId={channelId} botId={sender.id} used={usedAnswers} />
  ) : null
}

function Used({
  teamId,
  channelId,
  botId,
  used,
}: {
  teamId: string
  channelId: string
  botId: string
  used: UsedSavedAnswer[]
}) {
  const members = useTeamMembers(teamId)
  const conversation = useMemo(() => ({ teamId, sessionId: botId }), [teamId, botId])
  const card = useMemo(
    () => ({
      send: async (text: string) => {
        try {
          await api.agentPostChannelMessage(channelId, teamId, text, crypto.randomUUID())

          return true
        } catch (error) {
          toast.apiError(t('Could not send the message'), error, {
            fallback: t('Check your connection and try again.'),
          })

          return false
        }
      },
    }),
    [channelId, teamId],
  )
  // The post keeps ids alone: a name is the team's, and goes when its account does.
  const named = ({ userId }: { userId: string }) => {
    const name = members.find((member) => member.id === userId)?.name

    return { userId, ...(name ? { name } : {}) }
  }

  return (
    <CardConversationContext value={conversation}>
      <ConnectCardContext value={card}>
        <div className="flex w-full max-w-[455px] flex-col gap-1">
          {used.map((answer) => (
            <SavedAnswerLine
              key={answer.id}
              used={{
                ...answer,
                keptBy: named(answer.keptBy),
                ...(answer.editedBy ? { editedBy: named(answer.editedBy) } : {}),
              }}
            />
          ))}
        </div>
      </ConnectCardContext>
    </CardConversationContext>
  )
}
