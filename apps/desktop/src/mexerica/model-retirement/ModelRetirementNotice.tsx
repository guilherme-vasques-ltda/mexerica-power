// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// MEP-1467: says when the chosen model leaves the Anthropic API, and after that why it no longer
// answers. The choice stays the person's: the button only opens the model picker.
import { CalendarClock, TriangleAlert } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { locale, t } from '../../i18n'

import { retirementDate } from './retirement'

import type { AnthropicRetirement } from '../../../shared/mexerica/anthropic-retirement.ts'

export function ModelRetirementNotice({
  model,
  retirement,
  onChoose,
}: {
  model: string
  retirement: AnthropicRetirement
  onChoose: () => void
}) {
  const titleId = useId()
  const Icon = retirement.retired ? TriangleAlert : CalendarClock

  return (
    <div
      role={retirement.retired ? 'alert' : 'group'}
      aria-labelledby={titleId}
      className="mb-2 flex flex-wrap items-start gap-2 rounded-lg border border-line-control/80 bg-surface-muted px-3 py-2"
    >
      <Icon
        aria-hidden
        className={
          retirement.retired
            ? 'mt-0.5 h-4 w-4 shrink-0 text-error'
            : 'mt-0.5 h-4 w-4 shrink-0 text-status-warning'
        }
        strokeWidth={2}
      />
      <div className="min-w-0 flex-1">
        <div id={titleId} className="text-[12.5px] font-medium text-main">
          {retirement.retired
            ? t('{model} was retired from the Anthropic API.', { model })
            : t('{model} stops working on the Anthropic API on {date}.', {
                model,
                date: retirementDate(retirement.at, locale),
              })}
        </div>
        <div className="text-[12px] text-secondary">
          {retirement.retired
            ? t('Anthropic no longer accepts messages for it. Choose another model to send.')
            : t('After that, choose another model to keep sending. Your chats stay as they are.')}
        </div>
      </div>
      <Button size="sm" variant="secondary" className="shrink-0" onClick={onChoose}>
        {t('Choose another model')}
      </Button>
    </div>
  )
}
