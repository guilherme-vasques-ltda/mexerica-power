import { useLayoutEffect, useRef, useState } from 'react'

import { accountLeft, accountScoped, showsUser } from '../../app/accountStorage'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { privateBot } from '../chat/private-bot'
import { WikiQuotePopover } from '../wiki/WikiQuotePopover'

import { ExcerptQuestion } from './ExcerptQuestion'
import { useDirectExcerptQuestion } from './useExcerptQuestionAvailable'

import type { DirectExcerptQuestionScope } from '../../../shared/mexerica/chat-summary'
import type { AgentConversationDetail, AgentPersistedMessage, ChannelAgent } from '../../api'
import type { QuoteSelectionTarget } from '../chat-quote/contract'
import type { RefObject } from 'react'

type Props = {
  teamId: string
  userId: string
  sessionId: string
  detail: AgentConversationDetail | null
  agents: ChannelAgent[]
  active: boolean
  externalDirect?: boolean
  rootRef: RefObject<HTMLDivElement | null>
  composer: HTMLElement | null
  onQuote: (quote: QuoteSelectionTarget) => void
  insertIntoDraft?: (text: string) => void
}

export function ChannelQuoteScope(props: Props) {
  const {
    teamId,
    userId,
    sessionId,
    detail,
    agents,
    active,
    externalDirect,
    composer,
    insertIntoDraft,
  } = props
  const botId =
    active &&
    composer &&
    insertIntoDraft &&
    detail?.sessionId === sessionId &&
    !externalDirect &&
    !detail.externalBotDirect &&
    !detail.externalBotPrivateRoom &&
    !detail.activitySource?.linkedSlackThread &&
    !detail.slackThread &&
    privateBot(detail, teamId, userId)
  const agent = agents.length === 1 ? agents[0] : undefined
  const direct =
    botId &&
    agent?.sessionId === botId &&
    agent.ownerId === userId &&
    !agent.externalLinkId &&
    !agent.inactiveGuest
      ? { teamId, sessionId, directBotId: botId }
      : undefined
  const account = accountScoped('')

  return (
    <ChannelSelection
      key={JSON.stringify([account, teamId, userId, sessionId, direct?.directBotId])}
      {...props}
      direct={direct}
      account={account}
      title={agent?.title || detail?.title || ''}
    />
  )
}

function ChannelSelection({
  direct,
  account,
  title,
  active,
  teamId,
  userId,
  sessionId,
  externalDirect,
  rootRef,
  composer,
  onQuote,
  insertIntoDraft,
  detail,
}: Props & {
  direct?: DirectExcerptQuestionScope
  account: string
  title: string
}) {
  const [picked, pick] = useState<{ quote: QuoteSelectionTarget; source: AgentPersistedMessage }>()
  const insertion = useRef<symbol | undefined>(undefined)
  const viewer = useCurrentUser()?.id
  const present = () =>
    viewer === userId && !accountLeft() && showsUser(userId) && account === accountScoped('')
  const capability = useDirectExcerptQuestion(
    present() ? direct : undefined,
    userId,
    Boolean(picked),
  )
  const available = capability.data === true
  const sourceOf = (quote: QuoteSelectionTarget) =>
    detail?.messages.find((message) => message.id === quote.messageId)
  const source = picked && sourceOf(picked.quote)
  const excerpt =
    available &&
    present() &&
    picked &&
    source &&
    (source === picked.source ||
      (source.role === picked.source.role &&
        JSON.stringify(source.parts) === JSON.stringify(picked.source.parts)))
      ? picked.quote
      : undefined

  if (picked && !excerpt) pick(undefined)

  useLayoutEffect(
    () => () => {
      insertion.current = undefined
    },
    [excerpt],
  )

  const close = () => {
    pick(undefined)
    rootRef.current?.focus({ preventScroll: true })
  }

  const insert = async (text: string, revision?: number) => {
    if (!direct || !excerpt || !present() || insertion.current) return
    const refused = () => {
      close()
      toast.error(t('Selection unavailable. Select the original again.'))
    }

    if (revision === undefined || !Number.isSafeInteger(revision)) {
      refused()

      return
    }
    const attempt = Symbol('excerpt insertion')

    insertion.current = attempt
    try {
      const current = await window.api.mexericaExcerptQuestionAvailable(direct, {
        messageId: excerpt.messageId,
        revision,
      })

      if (insertion.current !== attempt || !present()) return
      if (!current) {
        refused()

        return
      }
      pick(undefined)
      composer
        ?.querySelector<HTMLElement>('[contenteditable="true"]')
        ?.focus({ preventScroll: true })
      insertIntoDraft?.(text)
    } catch (error) {
      if (insertion.current === attempt && present())
        toast.apiError(t('Could not prepare the draft'), error, {
          fallback: t('Check your connection and try again.'),
        })
    } finally {
      if (insertion.current === attempt) insertion.current = undefined
    }
  }

  return (
    <>
      <WikiQuotePopover
        {...{ teamId, sessionId, externalDirect, rootRef, onQuote }}
        active={active && !excerpt}
        canAskExcerpt={(quote) => Boolean(sourceOf(quote))}
        onAskExcerpt={
          direct && available && present()
            ? (quote) => {
                const selected = sourceOf(quote)

                if (!selected || !present()) return
                rootRef.current?.focus({ preventScroll: true })
                pick({ quote, source: selected })
              }
            : undefined
        }
      />
      {direct && excerpt && insertIntoDraft && (
        <ExcerptQuestion
          {...direct}
          title={title}
          excerpt={excerpt}
          onClose={close}
          onInsert={(text, revision) => void insert(text, revision)}
        />
      )}
    </>
  )
}
