import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'
import { hostOption } from '../drive/place'

import type { FurtherBot } from './furtherBots.ts'
import type { DriveHost } from '../drive/contract'

type Destination = '' | 'agent' | 'drive'

/** Where the excerpt goes. Nothing is chosen until the person says so. */
export function DestinationFields({
  destination,
  bots,
  botsPending,
  botsFailed,
  botId,
  chooseHost,
  hosts,
  hostsPending,
  host,
  onDestination,
  onBot,
  onHost,
}: {
  destination: Destination
  bots: readonly FurtherBot[]
  botsPending: boolean
  botsFailed: boolean
  botId: string
  chooseHost: boolean
  hosts: readonly DriveHost[]
  hostsPending: boolean
  host: string
  onDestination: (next: Destination) => void
  onBot: (id: string) => void
  onHost: (id: string) => void
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-main">{t('Choose where this goes.')}</legend>
      <label className="flex items-start gap-2">
        <input
          type="radio"
          name="quick-further-destination"
          className="mt-0.5 h-4 w-4"
          checked={destination === 'agent'}
          onChange={() => onDestination('agent')}
        />
        <span>
          <span className="block">{t('An Agent')}</span>
          <span className="block text-xs text-secondary">
            {t('This stays as a draft in your private chat. Nothing is sent.')}
          </span>
        </span>
      </label>
      {destination === 'agent' && (
        <AppSelect
          ariaLabel={t('Choose an Agent')}
          placeholder={botsPending ? t('Loading…') : t('Choose an Agent')}
          size="sm"
          value={botId}
          disabled={botsPending || bots.length === 0}
          options={bots.map((row) => ({ value: row.sessionId, label: row.title }))}
          onValueChange={onBot}
        />
      )}
      {destination === 'agent' && !botsPending && bots.length === 0 && !botsFailed && (
        <p role="status" className="text-xs text-secondary">
          {t('You have no Agent of your own here.')}
        </p>
      )}
      {destination === 'agent' && botsFailed && (
        <p role="alert" className="text-xs text-secondary">
          {t('Check your connection and try again.')}
        </p>
      )}
      <label className="flex items-start gap-2">
        <input
          type="radio"
          name="quick-further-destination"
          className="mt-0.5 h-4 w-4"
          checked={destination === 'drive'}
          onChange={() => onDestination('drive')}
        />
        <span>
          <span className="block">{t('My Drive')}</span>
          <span className="block text-xs text-secondary">
            {t('A copy is saved only for you, in your Drive. There is no public link.')}
          </span>
        </span>
      </label>
      {chooseHost && (
        <AppSelect
          ariaLabel={t('Computer that keeps your documents')}
          placeholder={hostsPending ? t('Loading…') : t('Choose a computer')}
          size="sm"
          value={host}
          options={hosts.map(hostOption)}
          onValueChange={onHost}
        />
      )}
    </fieldset>
  )
}
