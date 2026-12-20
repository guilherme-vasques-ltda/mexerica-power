import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { setEngineUpdates, useEngineUpdates } from '../engine-updates/use-engine-updates'

/** The one switch for the programs' automatic updates; a failed update shows its own notice. */
export function AutoUpdatesRow() {
  const { enabled } = useEngineUpdates()

  return (
    <div className="mt-3 flex items-center justify-between gap-3">
      <span className="text-[13px] text-main">
        {t('Keep these programs up to date by themselves')}
      </span>
      <Switch
        checked={enabled}
        label={t('Keep these programs up to date by themselves')}
        onChange={(next) =>
          void window.api
            .mexericaEngineUpdatesEnable(next)
            .then(setEngineUpdates, (err: unknown) =>
              toast.apiError(t('Could not change automatic updates'), err),
            )
        }
      />
    </div>
  )
}
