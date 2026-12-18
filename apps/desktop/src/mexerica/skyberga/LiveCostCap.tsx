import clsx from 'clsx'

import {
  isLiveCapCents,
  LIVE_CAP_DEFAULT_CENTS,
} from '../../../../../packages/skyberga/src/v1.4.ts'
import { SettingsCard, SettingsRow } from '../voice/SettingsCard'

import { sky } from './copy.ts'
import { formatUsd } from './live-view.ts'

import type { SkybergaSettingsPatch, SkybergaSettingsState } from './bridge.ts'

/** The caps a person can pick, in cents. */
const LIVE_CAP_CHOICES = [50, 100, 200, 500, 1000, 2000] as const

/**
 * The most one Live session may spend, on its own card. Fixed amounts only, as buttons: there is
 * nothing to type on this page. Main ends the session when its estimate reaches the cap.
 */
export function LiveCostCap({
  settings,
  disabled,
  onSave,
}: {
  settings: SkybergaSettingsState
  disabled: boolean
  onSave: (patch: SkybergaSettingsPatch) => void
}) {
  return (
    <SettingsCard title={sky('Cost cap per session')}>
      <SettingsRow
        label={sky('Cost cap per session')}
        description={sky(
          'Live ends when the estimated cost of the session reaches this value. The estimate uses the provider list price; the bill comes from the provider.',
        )}
        muted={disabled}
        control={
          <div
            role="group"
            aria-label={sky('Cost cap per session')}
            className="flex flex-wrap gap-1"
          >
            {LIVE_CAP_CHOICES.map((cents) => {
              const chosen = (settings.liveCapCents ?? LIVE_CAP_DEFAULT_CENTS) === cents

              return (
                <button
                  key={cents}
                  type="button"
                  data-live-cap={cents}
                  aria-pressed={chosen}
                  disabled={disabled}
                  onClick={() => {
                    if (!chosen && isLiveCapCents(cents)) onSave({ liveCapCents: cents })
                  }}
                  className={clsx(
                    'rounded-md border px-2 py-1 text-[12px] font-semibold tabular-nums outline-none',
                    'focus-visible:ring-2 focus-visible:ring-line-focus disabled:cursor-not-allowed disabled:opacity-60',
                    chosen
                      ? 'border-action-primary bg-state-selected text-main'
                      : 'border-line-control text-secondary hover:bg-state-hover',
                  )}
                >
                  {formatUsd(cents * 10_000)}
                </button>
              )
            })}
          </div>
        }
      />
    </SettingsCard>
  )
}
