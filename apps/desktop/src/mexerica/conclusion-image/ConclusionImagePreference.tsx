// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { conclusionImage } from './preference'

export function ConclusionImagePreference() {
  const enabled = conclusionImage.use()
  const label = t('Prepare images from replies')

  return (
    <div className="mt-8 flex items-center justify-between gap-4">
      <span className="text-[13px] text-main">{label}</span>
      <Switch label={label} checked={enabled} onChange={conclusionImage.set} />
    </div>
  )
}
