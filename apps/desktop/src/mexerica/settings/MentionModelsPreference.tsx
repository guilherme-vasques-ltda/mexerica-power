import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setMentionModelsEnabled, useMentionModelsEnabled } from '../mention/preference'

/** Suggestion switch: whether typing @ in a message offers the team's models. */
export function MentionModelsPreference() {
  const shown = useMentionModelsEnabled()
  const description = t('Show the team’s models when you type @ in a message.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Suggest models in @')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setMentionModelsEnabled} />
      </div>
    </fieldset>
  )
}
