// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'

import { AssistantMessage } from '../../components/agent/panel/AssistantMessage'
import { EARLIER_MESSAGES_PAGE_SIZE } from '../../components/agent/panel/model'
import { isShownMessage } from '../../components/agent/panel/turnBoundaries'
import { UserMessage } from '../../components/agent/panel/UserMessage'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { readHistoryPage } from './historyPage'

import type { HistoryPage, SearchHistory } from './historyPage'
import type { ConversationProps } from '../../components/agent/panel/conversationProps'

type Props = Pick<ConversationProps, 'tab' | 'teamId' | 'onOpenNuphosLink'> & {
  history: SearchHistory
  onOpen: () => void
}

export function HistoryExcerpt({ history, ...props }: Props) {
  if (!history.page)
    return (
      <div
        role="status"
        className="absolute inset-x-0 top-2 z-10 pointer-events-none text-center text-xs text-secondary"
      >
        <span className="rounded-full bg-agentCanvas px-2">{t('Loading earlier messages…')}</span>
      </div>
    )

  return <Excerpt key={history.page.before} initial={history.page} {...props} />
}

/** The two ends can grow independently. Only an explicit click fills the gap to the live tail. */
function Excerpt({
  initial,
  tab,
  teamId,
  onOpen,
  onOpenNuphosLink,
}: Omit<Props, 'history'> & { initial: HistoryPage }) {
  const [page, setPage] = useState(initial)
  const [busy, setBusy] = useState<'older' | 'newer' | null>(null)
  const current = useRef(false)
  const excerpt = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ node: HTMLElement; top: number } | null>(null)
  const base = tab.historyBaseIndex ?? 0

  useLayoutEffect(onOpen, [onOpen])
  // Prepending older messages should leave the line being read in place.
  useLayoutEffect(() => {
    const previous = anchor.current
    const scroll = excerpt.current?.closest<HTMLElement>('[data-quote-scroll-root]')

    if (scroll && previous?.node.isConnected)
      scroll.scrollTop += previous.node.getBoundingClientRect().top - previous.top
    anchor.current = null
  }, [page])
  useEffect(() => {
    current.current = true

    return () => {
      current.current = false
    }
  }, [])

  async function expand(side: 'older' | 'newer') {
    const older = side === 'older'
    const before = older ? page.first : Math.min(base, page.before + EARLIER_MESSAGES_PAGE_SIZE)
    const limit = older ? EARLIER_MESSAGES_PAGE_SIZE : before - page.before

    if (busy || limit <= 0 || before <= 0) return
    setBusy(side)
    try {
      const next = await readHistoryPage(teamId, tab.sessionId, { before, limit })

      if (!current.current) return
      const ids = new Set(page.messages.map((m) => m.id))
      const added = next.messages.filter((m) => !ids.has(m.id))

      if (older) {
        const node = excerpt.current?.querySelector<HTMLElement>('[data-message-id]')

        if (node) anchor.current = { node, top: node.getBoundingClientRect().top }
      }
      setPage(
        older
          ? {
              first: next.first < page.first ? next.first : 0,
              before: page.before,
              messages: [...added, ...page.messages],
            }
          : {
              first: page.first,
              before,
              messages: [...page.messages, ...added],
            },
      )
    } catch {
      if (current.current)
        toast.error(t("Couldn't load older messages"), t('Check your connection and try again.'))
    } finally {
      if (current.current) setBusy(null)
    }
  }

  const liveIds = new Set(tab.messages.map((m) => m.id))
  const messages = page.messages.filter((m) => !liveIds.has(m.id) && isShownMessage(m))

  return (
    <div ref={excerpt} data-earlier-messages className="mb-4 flex flex-col gap-4 px-3">
      {page.first > 0 && (
        <Button
          className="self-center"
          variant="ghost"
          size="xs"
          disabled={!!busy}
          onClick={() => void expand('older')}
        >
          {busy === 'older' ? t('Loading earlier messages…') : t('Load earlier messages')}
        </Button>
      )}
      {messages.map((message) => (
        <div key={message.id} data-message-id={message.id} className="transition-shadow">
          {message.role === 'user' ? (
            <UserMessage {...{ message, teamId, onOpenNuphosLink }} />
          ) : (
            <AssistantMessage
              {...{ message, teamId, onOpenNuphosLink }}
              sessionId={tab.sessionId}
              streaming={false}
              now={0}
              activityHistory
            />
          )}
        </div>
      ))}
      {page.before < base && (
        <Button
          className="self-center"
          variant="secondary"
          size="xs"
          disabled={!!busy}
          onClick={() => void expand('newer')}
        >
          {busy === 'newer' ? t('Loading…') : t('Load more')}
        </Button>
      )}
    </div>
  )
}
