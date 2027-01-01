// "Summarize conversation" (MEP-1965): asked for by the person, about the conversation on screen. Each
// entry opens the messages it came from. Nothing is written in the conversation or kept.
import { Popover } from '@base-ui/react/popover'
import clsx from 'clsx'
import { ArrowUpRight, Copy, RefreshCw, LoaderCircle, ScrollText, X } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { useSuspendTitlebarDrag } from '../../hooks/useSuspendTitlebarDrag'
import { t } from '../../i18n'
import { BergaMenuEntry } from '../berga/screen/menuEntries'
import { dispatchMessageSearchReveal } from '../search/useSearchMessageReveal'

import { useChatSummary, useChatSummaryAvailable } from './useChatSummary'

import type {
  ChatSummary,
  ChatSummaryKind,
  ChatSummarySource,
} from '../../../shared/mexerica/chat-summary'
import type { SummaryCheck, SummaryProblem } from './useChatSummary'
import type { ClipboardEvent, RefObject } from 'react'

type Conversation = {
  teamId: string
  sessionId: string
  kind: 'channel' | 'agent'
  /** False while the conversation stays mounted behind another view. */
  visible: boolean
  /** Berga's new screen: no button of its own; a menu row opens it, anchored to that menu. */
  menuAnchor?: RefObject<HTMLElement | null>
}

const KINDS: ChatSummaryKind[] = ['asked', 'happened', 'pending']

const headings = (): Record<ChatSummaryKind, string> => ({
  asked: t('What was asked'),
  happened: t('What happened'),
  pending: t('Still open'),
})

const problems = (): Record<SummaryProblem, string> => ({
  empty: t('There is nothing to summarize yet.'),
  unsupported: t('The AI of this conversation cannot write summaries.'),
  no_ai: t('To summarize, an AI you can use must take part in this conversation.'),
  ai_unavailable: t(
    'The AI of this conversation is not available now. Check that its computer is on and signed in.',
  ),
  limit: t('You reached today’s limit of summaries. Try again tomorrow.'),
  busy: t('Too many attempts; wait a few minutes'),
  closed: t('You can no longer open this conversation.'),
  gone: t('The messages behind this summary changed or are no longer in the conversation.'),
  failed: t('Could not summarize this conversation. Try again.'),
})

const refuse = (result: SummaryCheck, changed: string) =>
  toast.error(result === 'unknown' ? t('Could not reach the server. Try again.') : changed)

/** Asking again right away does not help with these. */
const FINAL: ReadonlySet<SummaryProblem> = new Set(['unsupported', 'no_ai', 'limit', 'closed'])

function Entries({
  summary,
  onOpen,
}: {
  summary: ChatSummary
  onOpen: (source: ChatSummarySource) => void
}) {
  const order = [
    ...new Set(summary.items.flatMap(({ sources }) => sources.map(({ messageId }) => messageId))),
  ]

  return KINDS.map((kind) => {
    const items = summary.items.filter((item) => item.kind === kind)

    return (
      items.length > 0 && (
        <section key={kind} className="flex flex-col gap-1">
          <h3 className="text-[12px] font-medium text-secondary">{headings()[kind]}</h3>
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li key={item.text} className="text-[13px] leading-5 text-main">
                <span dir="auto" className="selectable break-words">
                  {item.text}
                </span>
                <span className="-ms-2 flex flex-wrap gap-x-1">
                  {item.sources.map((source) => (
                    <Button
                      key={source.messageId}
                      variant="ghost"
                      size="xs"
                      className="text-link"
                      onClick={() => onOpen(source)}
                    >
                      <ArrowUpRight aria-hidden className="size-3" />
                      {t('Source {id}', { id: order.indexOf(source.messageId) + 1 })}
                    </Button>
                  ))}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )
    )
  })
}

function SummaryPopover({ teamId, sessionId, kind, visible, menuAnchor }: Conversation) {
  const [open, setOpen] = useState(false)

  if (open && !visible) setOpen(false)
  const { summary, problem, pending, ask, check } = useChatSummary(teamId, sessionId, open)

  useSuspendTitlebarDrag(open)

  const change = (next: boolean) => {
    setOpen(next)
    if (!next || pending) return
    if (summary) void check()
    else ask()
  }
  const openSource = async (source: ChatSummarySource) => {
    const result = await check(source)

    if (result !== 'holds') {
      refuse(result, t('This message changed or is no longer in the conversation.'))

      return
    }
    // The panel would cover the message it leads to.
    setOpen(false)
    dispatchMessageSearchReveal({
      sessionId,
      messageId: source.messageId,
      messageIndex: source.index,
      conversationKind: kind,
    })
  }

  const copy = async (event?: ClipboardEvent) => {
    const text = event
      ? String(window.getSelection() ?? '')
      : KINDS.flatMap((kind) => {
          const entries = summary?.items
            .filter((item) => item.kind === kind)
            .map((item) => item.text)

          return entries?.length ? [[headings()[kind], ...entries].join('\n')] : []
        }).join('\n\n')

    if (!text || !summary) return
    event?.preventDefault()
    const result = await check()

    if (result !== 'holds') return refuse(result, t('Not copied: this summary was out of date.'))
    try {
      await navigator.clipboard.writeText(text)
      if (!event) toast.success(t('Copied'))
    } catch (error) {
      toast.apiError(t('Could not copy'), error, { fallback: t('Clipboard was blocked.') })
    }
  }

  return (
    <Popover.Root open={open} onOpenChange={change}>
      {menuAnchor ? (
        <BergaMenuEntry
          id="summary"
          label={t('Summarize conversation')}
          icon={<ScrollText className="size-3.5" strokeWidth={1.8} aria-hidden />}
          onSelect={() => change(true)}
        />
      ) : (
        <Popover.Trigger
          render={
            <IconButton
              label={t('Summarize conversation')}
              data-chat-summary-button=""
              icon={<ScrollText strokeWidth={1.8} aria-hidden />}
              className="titlebar-no-drag ms-0.5 text-secondary hover:text-main aria-expanded:bg-state-selected aria-expanded:text-main"
            />
          }
        />
      )}
      <Popover.Portal>
        <Popover.Positioner
          anchor={menuAnchor}
          side="bottom"
          align="end"
          sideOffset={6}
          className="z-floating"
        >
          <Popover.Popup
            finalFocus={menuAnchor}
            style={{ transformOrigin: 'var(--transform-origin)' }}
            className={(state) =>
              clsx(
                't-dropdown flex max-h-[min(32rem,70vh)] w-[340px] max-w-[calc(100vw-2rem)] flex-col rounded-xl border border-line-control/60 bg-surface-raised shadow-[shadow:var(--surface-shadow)] outline-none',
                state.open && 'is-open',
              )
            }
          >
            <div className="flex items-center gap-2 pb-1 pe-2 ps-4 pt-2">
              <Popover.Title className="min-w-0 flex-1 truncate text-[13px] font-medium text-main">
                {t('Summarize conversation')}
              </Popover.Title>
              <Popover.Close
                render={<IconButton size="sm" label={t('Close')} icon={<X aria-hidden />} />}
              />
            </div>
            <div
              onCopy={(event) => void copy(event)}
              className="t-scroll-fade flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-2 scrollbar-thin"
            >
              <div role="status" className="empty:hidden">
                {pending && (
                  <p className="flex items-center gap-2 text-[13px] text-secondary">
                    <LoaderCircle
                      aria-hidden
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                    />
                    {t('Summarizing this conversation…')}
                  </p>
                )}
                {problem && !pending && (
                  <p className="text-[13px] leading-5 text-secondary">{problems()[problem]}</p>
                )}
              </div>
              {summary?.partial && (
                <p className="text-[12px] leading-4 text-secondary">
                  {t(
                    'Only part of this conversation was read: older messages or the end of long ones were left out.',
                  )}
                </p>
              )}
              {summary && (
                <Entries summary={summary} onOpen={(source) => void openSource(source)} />
              )}
            </div>
            <div className="flex flex-col items-end gap-2 px-3 pb-3 pt-1">
              {summary && (
                <p className="w-full px-1 text-[12px] leading-4 text-secondary">
                  {t('Written by AI from the messages linked here. It is not saved.')}
                </p>
              )}
              {!pending && (summary || (problem && !FINAL.has(problem))) && (
                <div className="flex flex-wrap justify-end gap-1">
                  {summary && (
                    <Button variant="ghost" size="sm" onClick={() => void copy()}>
                      <Copy aria-hidden className="size-3.5" />
                      {t('Copy')}
                    </Button>
                  )}
                  <Button variant="secondary" size="sm" onClick={ask}>
                    <RefreshCw aria-hidden className="size-3.5" />
                    {summary ? t('Summarize again') : t('Try again')}
                  </Button>
                </div>
              )}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}

/** The header button. Each conversation has its own, so one's summary never shows over another. */
export function ChatSummaryButton(conversation: Conversation) {
  return useChatSummaryAvailable() ? (
    <SummaryPopover key={`${conversation.teamId}:${conversation.sessionId}`} {...conversation} />
  ) : null
}
