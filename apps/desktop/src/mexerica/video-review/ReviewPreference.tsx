import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { videoReview } from './preference'

export function ReviewPreference() {
  const enabled = videoReview.use()

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Video review')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">
          {t('Mark moments in videos and add comments to your draft.')}
        </span>
        <Switch label={t('Video review')} checked={enabled} onChange={videoReview.set} />
      </div>
    </fieldset>
  )
}
