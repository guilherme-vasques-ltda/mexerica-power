import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { setBotFixEnabled, useBotFixEnabled } from '../project-workspaces/bot-fix-preference'

/** Appearance group: whether isolated copies offer the Bot fix for conflicts. */
export function BotFixPreference() {
  const shown = useBotFixEnabled()
  const description = t('Shows the button to ask the Bot to fix conflicts in isolated copies.')

  return (
    <fieldset className="mt-8">
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Isolated copies')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch label={description} checked={shown} onChange={setBotFixEnabled} />
      </div>
    </fieldset>
  )
}
