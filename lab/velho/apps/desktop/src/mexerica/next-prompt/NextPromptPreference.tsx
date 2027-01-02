import { Switch } from '../../components/ui/Switch'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { setShowsNextPrompt, useShowsNextPrompt } from './preference'

/** Appearance group: whether this account sees suggested next messages on this device. */
export function NextPromptPreference() {
  const accountId = useCurrentUser()?.id
  const shows = useShowsNextPrompt()
  const description = t('Show the suggested next message in Tasks on this device.')

  if (!accountId) return null

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Suggested next message')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch
          label={description}
          checked={shows}
          onChange={(next) => setShowsNextPrompt(accountId, next)}
        />
      </div>
      <p className="mt-1 text-[12px] text-tertiary">
        {t(
          'Hiding only affects you on this device. It does not change what others see or reduce AI use.',
        )}
      </p>
    </fieldset>
  )
}
