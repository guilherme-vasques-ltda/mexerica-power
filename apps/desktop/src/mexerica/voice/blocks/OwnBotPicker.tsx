import clsx from 'clsx'

import { t } from '../../../i18n'
import { SettingsRow } from '../SettingsCard'

import { useOwnBots } from './use-own-bots'

/** Which of the person's own Bots may use a service they pay for, one button each. */
export function OwnBotPicker({
  teamId,
  picked,
  disabled,
  onToggle,
  label = t('Which Bots can use it'),
  hint = t('Only in messages you send to the Bot yourself.'),
}: {
  teamId: string
  picked: string[]
  disabled: boolean
  onToggle: (botId: string, on: boolean) => void
  label?: string
  hint?: string
}) {
  const bots = useOwnBots(teamId, true)

  return (
    <SettingsRow label={label} description={bots.length ? hint : t('No Bots yet')}>
      {bots.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {bots.map((bot) => {
            const on = picked.includes(bot.sessionId)

            return (
              <button
                key={bot.sessionId}
                type="button"
                aria-pressed={on}
                aria-disabled={disabled || undefined}
                onClick={() => {
                  if (!disabled) onToggle(bot.sessionId, !on)
                }}
                className={clsx(
                  'max-w-48 truncate rounded-full border px-2.5 py-1 text-[12px] outline-none focus-visible:ring-1 focus-visible:ring-line-focus',
                  on
                    ? 'border-action-primary bg-action-primary/10 text-main'
                    : 'border-line-control bg-surface-muted text-secondary',
                )}
              >
                {bot.title || t('Bot|deviceApps')}
              </button>
            )
          })}
        </div>
      )}
    </SettingsRow>
  )
}
