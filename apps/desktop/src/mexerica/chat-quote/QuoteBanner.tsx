// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { ChevronDown, ChevronUp, CornerUpLeft, X } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { IconButton } from '../../components/ui/icon-button'

import { MAX_QUOTE_TEXT_CHARS, wasShortened } from './contract'
import { quotePreview } from './quotePreview'

import type { AgentMessageReply } from '../../api'

/**
 * What the next message answers, above the composer: an excerpt the person picked,
 * or a whole post in a channel, inset past the faces on both sides.
 * Uses `data-composer-overlay` so `useComposerOverlay` keeps bottom transcript room.
 */
export function QuoteBanner({
  quote,
  wholeMessage = false,
  onCancel,
}: {
  quote: AgentMessageReply
  wholeMessage?: boolean
  onCancel: () => void
}) {
  const [opened, setOpened] = useState<AgentMessageReply | null>(null)
  const expanded = opened === quote
  const preview = quotePreview(quote)

  return (
    <div
      data-composer-overlay=""
      className={clsx(
        wholeMessage ? 'mx-[2.375rem]' : 'mx-4 mb-1.5',
        'flex items-start gap-2 rounded-xl border-s-2 border-line-control py-1.5 ps-3 pe-1 text-xs leading-4 [background:linear-gradient(var(--color-state-hover),var(--color-state-hover)),rgb(var(--color-surface-sheet))]',
      )}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 font-medium text-secondary">
          <CornerUpLeft className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden />
          <span className="truncate">
            {preview.quotedBy ??
              (wholeMessage
                ? t('Replying to {name}', { name: quote.authorName })
                : t('Quoting {name}', { name: quote.authorName }))}
          </span>
        </div>
        <div
          dir="auto"
          className={
            expanded
              ? 'max-h-32 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-secondary'
              : 'line-clamp-2 [overflow-wrap:anywhere] text-tertiary'
          }
        >
          {expanded ? quote.text : preview.text}
        </div>
        {!wholeMessage && wasShortened(quote.text) && (
          <div className="text-tertiary">
            {t('Only the first {count} characters of your selection will be quoted.', {
              count: MAX_QUOTE_TEXT_CHARS,
            })}
          </div>
        )}
      </div>
      <IconButton
        size="sm"
        aria-expanded={expanded}
        label={expanded ? t('Collapse') : t('Expand')}
        icon={expanded ? <ChevronUp /> : <ChevronDown />}
        onClick={() => setOpened(expanded ? null : quote)}
      />
      <IconButton
        size="sm"
        label={wholeMessage ? t('Cancel reply') : t('Cancel quote')}
        shortcut="Esc"
        icon={<X />}
        onClick={onCancel}
      />
    </div>
  )
}
