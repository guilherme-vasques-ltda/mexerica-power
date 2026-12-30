import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { isMac } from '../../lib/platform'

import { questionIndicator } from './preference'

export function QuestionIndicatorPreference() {
  const checked = questionIndicator.use()

  if (!isMac || !window.api.mexericaQuestionIndicator) return null
  const title = t('Questions in the menu bar')

  return (
    <div className="flex items-center justify-between gap-4 border-t border-line-control py-3.5">
      <span className="text-[13px] text-main">{title}</span>
      <Switch label={title} checked={checked} onChange={questionIndicator.set} />
    </div>
  )
}
