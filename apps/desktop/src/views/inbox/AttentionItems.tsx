import { CircleMinus, CirclePause, CircleX } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import {
  attentionDetail,
  attentionHeadline,
  attentionOpenLabel,
} from '../../mexerica/berga/attention'

import type { BergaAttentionItem } from '../../mexerica/berga/contract'

function iconFor(kind: BergaAttentionItem['kind']) {
  if (kind === 'task_failed') return CircleX
  if (kind === 'step_blocked') return CircleMinus

  return CirclePause
}

/**
 * Tasks that failed and routines the server paused: they wait on the person like a question,
 * and the button opens the conversation that holds the case. "Dismiss" sets one aside on this device.
 */
export function AttentionItems({
  items,
  onOpen,
  onDismiss,
}: {
  items: readonly BergaAttentionItem[]
  onOpen: (sessionId: string) => void
  onDismiss: (item: BergaAttentionItem) => void
}) {
  if (items.length === 0) return null

  return (
    <section
      aria-label={t('Needs a look')}
      className="flex-shrink-0 border-b border-line-control/70"
    >
      <div className="px-4 pt-3 pb-1 text-[12px] font-medium text-tertiary">
        {t('Needs a look')}
      </div>
      <ul>
        {items.map((item) => {
          const detail = attentionDetail(item)
          const { sessionId } = item
          const Icon = iconFor(item.kind)

          return (
            <li key={item.key} className="flex items-start gap-2.5 px-4 py-2.5 text-[12.5px]">
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-tertiary" strokeWidth={1.75} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-main">{attentionHeadline(item)}</span>
                {detail && <span className="block truncate text-tertiary">{detail}</span>}
              </span>
              {sessionId && (
                <Button size="xs" variant="secondary" onClick={() => onOpen(sessionId)}>
                  {attentionOpenLabel(item.kind)}
                </Button>
              )}
              <Button size="xs" variant="ghost" onClick={() => onDismiss(item)}>
                {t('Dismiss')}
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
