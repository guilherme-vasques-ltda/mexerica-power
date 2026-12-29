// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ChevronDown, ChevronUp, CornerUpLeft, X } from 'lucide-react'
import { useState } from 'react'

import { t } from '../../i18n'
import { stripMarkdown } from '../../lib/agentStopNotification'
import { IconButton } from '../../components/ui/icon-button'

import type { AgentMessageReply } from '../../api'

/**
 * Removable quoted-excerpt banner displayed above the Task composer.
 * Uses `data-composer-overlay` so `useComposerOverlay` keeps bottom transcript room.
 */
export function QuoteBanner({
  quote,
  onCancel,
}: {
  quote: AgentMessageReply
  onCancel: () => void
}) {
  const [opened, setOpened] = useState<AgentMessageReply | null>(null)
  const expanded = opened === quote
  const preview = expanded ? quote.text : stripMarkdown(quote.text)

  return (
    <div
      data-composer-overlay=""
      className="mx-4 mb-1.5 flex items-start gap-2 rounded-xl border-s-2 border-line-control py-1.5 ps-3 pe-1 text-xs leading-4 [background:linear-gradient(var(--color-state-hover),var(--color-state-hover)),rgb(var(--color-surface-sheet))]"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1 font-medium text-secondary">
          <CornerUpLeft className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden />
          <span className="truncate">{t('Quoting {name}', { name: quote.authorName })}</span>
        </div>
        <div
          className={
            expanded
              ? 'max-h-32 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] text-secondary'
              : 'line-clamp-2 [overflow-wrap:anywhere] text-tertiary'
          }
        >
          {preview}
        </div>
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
        label={t('Cancel quote')}
        shortcut="Esc"
        icon={<X />}
        onClick={onCancel}
      />
    </div>
  )
}
