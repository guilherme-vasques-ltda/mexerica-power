import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'

import { setEngineUpdates, useEngineUpdates } from './use-engine-updates'

import type { EngineUpdateEntry } from './contract'

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' })

function engineStatusText(engine: EngineUpdateEntry): string {
  if (engine.status === 'updating') return t('Updating…')
  if (engine.status === 'failed') return t('Could not update {name}', { name: engine.name })
  if (engine.status === 'unsupported')
    return t('{name} 2 does not work with Mexerica yet. Go back to version 1.', {
      name: engine.name,
    })
  if (engine.status === 'manual') return t('Updated outside this app')
  if (engine.updatedAt) return t('Updated on {date}', { date: day(engine.updatedAt) })
  if (engine.checkedAt) return t('Checked on {date}', { date: day(engine.checkedAt) })

  return t('Waiting for the first check')
}

/** Each engine's version and last update, and the switch for keeping them current by themselves. */
export function EngineUpdatesCard() {
  const state = useEngineUpdates()

  if (state.engines.length === 0) return null

  const change = (request: Promise<Parameters<typeof setEngineUpdates>[0]>) =>
    request.then(setEngineUpdates, (err: unknown) =>
      toast.apiError(t('Could not change automatic updates'), err),
    )

  return (
    <div className="mt-3 rounded-lg border border-line-control bg-surface p-4">
      <label className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[13px] font-medium text-main">
            {t('Update engines automatically')}
          </div>
          <p className="mt-1 text-[12px] text-tertiary">
            {t(
              'Checks when the app opens and every few hours. It waits while a task is running, so no chat is cut off.',
            )}
          </p>
        </div>
        <Switch
          checked={state.enabled}
          label={t('Update engines automatically')}
          onChange={(enabled) => void change(window.api.mexericaEngineUpdatesEnable(enabled))}
        />
      </label>
      <div className="mt-3 text-[12px] font-medium text-secondary">{t('Engines')}</div>
      <ul className="mt-1 divide-y divide-line-control/70">
        {state.engines.map((engine) => (
          <li key={engine.provider} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-[13px] text-main">
                {engine.name}
                {engine.version && <span className="ml-1.5 text-tertiary">v{engine.version}</span>}
              </div>
              <p className="text-[12px] text-tertiary" role="status">
                {engineStatusText(engine)}
              </p>
            </div>
            {engine.status === 'failed' && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void change(window.api.mexericaEngineUpdatesRetry(engine.provider))}
              >
                {t('Try again')}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
