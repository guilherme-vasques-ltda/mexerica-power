import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { effortLabel, modelChoiceLabel } from '../../lib/configLabels'
import type { SessionConfigOption } from '../../api/session-config-types'

type Choice = SessionConfigOption['options'][number]

export function ApplyModel({
  model,
  effort,
  disabled,
  onApply,
}: {
  model?: Choice
  effort?: Choice
  disabled: boolean
  onApply: () => void
}) {
  const summary = [
    t('Conversation'),
    model && modelChoiceLabel(model),
    effort && effortLabel(effort),
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div className="flex shrink-0 items-center gap-2 px-3 py-2">
      <span
        role="status"
        title={summary}
        className="min-w-0 flex-1 truncate text-xs text-secondary"
      >
        {summary}
      </span>
      <Button size="sm" disabled={disabled} onClick={onApply}>
        {t('Apply')}
      </Button>
    </div>
  )
}
