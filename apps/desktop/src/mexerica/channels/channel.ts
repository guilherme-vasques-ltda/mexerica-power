import { joinNames } from '../../components/agent/joinNames'
import { nameChip } from '../../components/agent/panel/composerMentionChips'
import { botOfChannel } from '../../components/channels/botChats'
import { locale, t } from '../../i18n'

import type {
  AgentConversation,
  AgentConversationDetail,
  AgentPersistedMessage,
  GeneralAccess,
} from '../../api/agent-types'

type Chat = Pick<
  AgentConversation,
  'group' | 'faces' | 'groupPhoto' | 'external' | 'externalBotDirect'
>

/** Whether a chat wears the channel's #: not one Agent's chat, an outside app's, or one with its own photo. */
export function wearsChannelMark(chat: Partial<Chat> | null | undefined) {
  return Boolean(
    chat && !botOfChannel(chat) && !chat.groupPhoto && !chat.external && !chat.externalBotDirect,
  )
}

/** Who in the team sees a channel, in the words every channel screen uses. */
export const channelAccess = (value: GeneralAccess) =>
  ({
    none: {
      title: t('Only people added'),
      detail: t('Only people someone in the channel adds'),
    },
    view: { title: t('The whole team can see'), detail: t('Only people in the channel reply') },
    reply: {
      title: t('The whole team sees and replies'),
      detail: t('Anyone in the team can find the channel'),
    },
  })[value]

/** Changes when someone comes in or leaves: by an invitation, which the timeline tells, or by writing. */
export const peopleRevision = (
  detail: Pick<AgentConversationDetail, 'participantIds' | 'timelineEvents'>,
) => `${String(detail.timelineEvents?.length ?? 0)}:${(detail.participantIds ?? []).join()}`

/** Up to three names in full; past that, two and how many more. */
export const listNames = (names: string[]) =>
  names.length > 3 ? joinNames(names) : new Intl.ListFormat(locale).format(names)

/** The Agent that wrote a post, for a reply to it. */
export function repliedAgent(messages: readonly AgentPersistedMessage[], id?: string) {
  const sender = messages.find((message) => id && message.id === id)?.metadata?.sender

  return sender?.type === 'agent' ? sender.id : undefined
}

/** Puts a mention at the end of the message being written, as picking it in the `@` menu does. */
export function mentionInComposer(composer: HTMLElement | null, name: string, id: string) {
  const editor = composer?.querySelector<HTMLElement>('[contenteditable="true"]')

  if (!editor) return
  const after = document.createTextNode(' ')

  if (editor.textContent && !/\s$/u.test(editor.textContent)) editor.append(' ')
  editor.append(nameChip(name, id), after)
  editor.focus()
  window.getSelection()?.collapse(after, 1)
  editor.dispatchEvent(new InputEvent('input', { bubbles: true }))
}
