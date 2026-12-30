import { Switch } from '../../../components/ui/Switch'
import { t } from '../../../i18n'

import { setDeliverableReviewEnabled, useDeliverableReviewEnabled } from './listPreference'

export function DeliverablesReviewPreference() {
  const enabled = useDeliverableReviewEnabled()
  const label = t('Search and prepare drafts from deliverables')

  return (
    <div className="mt-2 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{label}</span>
      <Switch label={label} checked={enabled} onChange={setDeliverableReviewEnabled} />
    </div>
  )
}
