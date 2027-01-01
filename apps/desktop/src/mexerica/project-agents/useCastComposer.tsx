// The message box of a project's chat with other Agents in it (MEP-2961): @ offers them, the line
// below says who will answer, and a message that cites them goes to them.
import { createElement } from 'react'

import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { useProjectCast } from './cast'
import { CitedStatus } from './CitedStatus'
import { citedIn, otherChips } from './route'
import { WhoAnswers } from './WhoAnswers'

import type { ChannelAgent } from '../../api/agent-types'
import type { ComposerSend } from '../../components/agent/panel/composerMentionChips'
import type { useComposerMentions } from '../../components/agent/panel/useComposerMentions'
import type { ReactNode } from 'react'

type Box = {
  onSend?: ComposerSend
  mentionScope?: Parameters<typeof useComposerMentions>[2]
  aboveStatus?: ReactNode
}

/** What the box of this chat does differently; nothing in any other chat. */
export function useCastComposer(box: Box | undefined | null | false) {
  const cast = useProjectCast()
  const selfId = useCurrentUser()?.id ?? ''

  if (!box || !box.onSend || !cast || cast.agents.length === 0) return {}
  const { onSend, mentionScope, aboveStatus } = box
  const offered = [cast.own, ...cast.agents].map(
    (agent) =>
      ({
        sessionId: agent.sessionId,
        title: agent.name,
        avatar: agent.avatar,
        provider: agent.provider,
        ownerId: selfId,
        mentionModes: true,
        callOnly: true,
      }) as unknown as ChannelAgent,
  )
  // eslint-disable-next-line sonarjs/function-return-type -- ComposerSend answers now or later
  const send: ComposerSend = (text, filePaths, mentions, options) => {
    const { agentIds, own } = citedIn(
      cast,
      (mentions ?? []).map(({ id }) => id),
    )
    const usual = () => onSend(text, filePaths, otherChips(mentions), options)

    if (agentIds.length === 0) return usual()
    if (!own && filePaths.length > 0) {
      toast.error(t('A cited Agent receives only text. Remove the attachment to send.'))

      return false
    }

    return cast
      .cite({ messageId: crypto.randomUUID(), text, agentIds, alsoBot: own })
      .then(() => (own ? usual() : true))
      .catch(() => {
        toast.error(t('Could not call the Agent. Try again.'))

        return false
      })
  }

  return {
    onSend: send,
    mentionScope: mentionScope && { ...mentionScope, only: { agents: offered, selfId } },
    hint: createElement(WhoAnswers, { cast }),
    aboveStatus: (
      <>
        {aboveStatus}
        <CitedStatus cast={cast} />
      </>
    ),
    controlsBelow: true,
  }
}
