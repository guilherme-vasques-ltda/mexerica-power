// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'

import { t } from '../../../i18n'
import { useQuoteJump } from '../../../mexerica/chat-quote/jumpToMessage'
import { quotePreview } from '../../../mexerica/chat-quote/quotePreview'

import type { AgentMessageReply } from '../../../api'

/**
 * The message a reply answers, at the top of the reply's own bubble: its
 * author, then two lines of it as plain text, so a link reads as its label.
 * Clicking it goes there when it is in the chat.

 *
 * In a bubble it spans the bubble's full width but never widens it: `contain`
 * keeps a long quote from stretching a short reply past `min-w`. That minimum
 * reads the message row's width (`cqw`; the row is an inline-size container),
 * less the avatar, the reply button's room, gaps and bubble padding, so a
 * narrow pane shrinks the quote with its bubble instead of spilling it.
 */
export function ReplyQuote({
  reply,
  mine,
  standalone = false,
}: {
  reply: AgentMessageReply
  mine: boolean
  /** Above a reply of files alone, with no bubble to fill: it keeps a modest width. */
  standalone?: boolean
}) {
  const { id } = reply
  const { text, quotedBy } = quotePreview(reply)
  const quoteJump = useQuoteJump()

  return (
    <button
      type="button"
      data-quote-ignore=""
      title={text}
      disabled={!id}
      onClick={(event) => id && quoteJump(id, event.currentTarget)}
      className={clsx(
        '-mx-1 mb-1.5 flex w-[calc(100%+0.5rem)] flex-col items-start overflow-hidden rounded-lg px-2.5 py-1.5 text-left text-[12.5px] leading-[18px]',
        standalone
          ? 'max-w-[18rem] min-w-0'
          : 'min-w-[min(15rem,calc(100cqw-6rem))] [contain:inline-size]',
        mine ? 'bg-white/15' : 'bg-black/5',
      )}
    >
      <span className="max-w-full truncate font-medium opacity-90">
        {quotedBy ?? reply.authorName}
      </span>
      {/* A run with no break point (a CSV header, a URL) wraps anywhere: otherwise
          its width is the line's own and it spills out of the bubble and the chat. */}
      <span
        dir="auto"
        className="line-clamp-2 w-full whitespace-pre-line [overflow-wrap:anywhere] opacity-80"
      >
        {text}
      </span>
      {id && <span className="sr-only"> — {t('Jump to original message')}</span>}
    </button>
  )
}
