import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { TriggerItemsList } from './TriggerItemsList'

/** One job per item, without repeating what was handled (MEP-1783). */
export function TriggerItemJobsField({
  teamId,
  triggerId,
  value,
  saved,
  disabled,
  onChange,
  onOpenConversation,
  quote,
}: {
  teamId: string
  triggerId: string
  value: boolean
  /** Whether it is already on in the server: only then there may be items. */
  saved: boolean
  disabled: boolean
  onChange: (value: boolean) => void
  quote?: { value: boolean; canEnable: boolean; onChange: (value: boolean) => void }
  onOpenConversation?: (sessionId: string) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 space-y-1">
          <p className="text-secondary">{t('One job per item')}</p>
          <p className="text-xs leading-5 text-secondary">
            {t(
              'Each client, order or pull request the Bot finds gets its own job, and one already handled is skipped until it changes. Each run opens up to 20 jobs, and each job uses your AI.',
            )}
          </p>
        </div>
        <Switch
          checked={value}
          label={t('One job per item')}
          disabled={disabled}
          onChange={onChange}
        />
      </div>
      {value && quote && (
        <div className="ms-3 flex items-center justify-between gap-4">
          <p className="text-secondary">{t('Require one quote per order')}</p>
          <Switch
            checked={quote.value}
            label={t('Require one quote per order')}
            disabled={disabled || (!quote.canEnable && !quote.value)}
            onChange={quote.onChange}
          />
        </div>
      )}
      {value && saved && (
        <TriggerItemsList
          key={JSON.stringify([teamId, triggerId])}
          teamId={teamId}
          triggerId={triggerId}
          onOpenConversation={onOpenConversation}
        />
      )}
    </div>
  )
}
