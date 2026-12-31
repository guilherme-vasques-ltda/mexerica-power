import { useQuery } from '@tanstack/react-query'
import { useCallback, useSyncExternalStore } from 'react'

import { joinNames } from '../../components/agent/joinNames'
import { PersonFace } from '../../components/agent/PersonFace'
import { MENTION_ATTR } from '../../components/agent/panel/messageMentionText'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { participantsQuery } from '../../lib/query/team'

import { whoAnswers } from './whoAnswers'

import type { ChannelAgent } from '../../api'
import type { Answering } from './whoAnswers'

const editorOf = (composer: HTMLElement | null) =>
  composer?.querySelector<HTMLElement>('[contenteditable="true"]')

/** The mentions of the message being written; its words only once they hold an `@`. */
function useDraftAddressing(composer: HTMLElement | null) {
  const subscribe = useCallback(
    (changed: () => void) => {
      const observer = new MutationObserver(changed)

      if (composer) observer.observe(composer, { subtree: true, childList: true, characterData: true })

      return () => observer.disconnect()
    },
    [composer],
  )
  const read = () => {
    const editor = editorOf(composer)
    const chips = [...(editor?.querySelectorAll(`[${MENTION_ATTR}]`) ?? [])].map(
      (chip) => chip.getAttribute(MENTION_ATTR) ?? '',
    )
    const text = editor?.textContent ?? ''

    return JSON.stringify({ chips, text: text.includes('@') ? text : '' })
  }

  return JSON.parse(useSyncExternalStore(subscribe, read)) as { chips: string[]; text: string }
}

function words({ kind, agents }: Answering, everyone: number) {
  const names = joinNames(agents.map((agent) => agent.title))
  const one = agents.length === 1

  switch (kind) {
    case 'can':
      if (agents.length > 3)
        return t('{count} Agents of the channel can answer', { count: agents.length })

      return one ? t('{name} can answer', { name: names }) : t('{names} can answer', { names })
    case 'only':
      return one ? t('Only {name} answers', { name: names }) : t('Only {names} answer', { names })
    case 'paused':
      if (agents.length === everyone && !one) return t('The Agents of this channel are paused')

      return one
        ? t('{name} is paused here and does not answer', { name: names })
        : t('{names} are paused here and do not answer', { names })
    case 'nobody':
      return t('No Agent answers')
    case 'people':
      return t('Only the people in the channel get it')
  }
}

/** In a channel's message box: who will answer what is being written. */
export function WhoAnswers({
  teamId,
  channelId,
  viewerId,
  agents,
  repliedTo,
  composer,
}: {
  teamId: string
  channelId: string
  viewerId: string
  agents: ChannelAgent[]
  /** The Agent whose post is being replied to. */
  repliedTo?: string
  composer: HTMLElement | null
}) {
  const people = useQuery(participantsQuery(teamId, channelId), queryClient).data?.participants
  const answering = whoAnswers(agents, { ...useDraftAddressing(composer), repliedTo })
  const outside = people && !people.some((person) => person.id === viewerId)
  const faces = answering.kind === 'nobody' ? [] : answering.agents.slice(0, 3)

  return (
    <span className="flex min-w-0 flex-1 items-center gap-2 ps-1 text-[12px] text-secondary">
      {!outside && faces.length > 0 && (
        <span aria-hidden className="flex shrink-0 -space-x-1 @max-[320px]:hidden">
          {faces.map((agent) => (
            <PersonFace
              key={agent.sessionId}
              person={{ id: agent.sessionId, name: agent.title, email: '', agent }}
              size={20}
              className="!rounded-full"
            />
          ))}
        </span>
      )}
      <span role="status" className="min-w-0 truncate" dir="auto">
        {outside
          ? t('Sending puts you in the channel')
          : answering.kind === 'can'
            ? `${words(answering, agents.length)}. ${t('Use @ to call someone.')}`
            : words(answering, agents.length)}
      </span>
    </span>
  )
}
