import { CircleAlert, ExternalLink } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useBotsOn } from './bots'
import { ConnectionFields } from './ConnectAiParts'
import { ConnectionChecks } from './ConnectionChecks'
import { VercelTokenPassNotice } from './ConnectNotices'
import { keyIssuerMessage } from './keyIssuerMessage'

import type { ConnectAiProvider } from './catalog'
import type { CardsDraft } from './connectAiDraft'
import type { useConnectionChecks } from './verifyKey'
import type { LocalEngine } from '../engine/contract'

/** The key of a new connection, or a new key for `embedded`: typed, tested, then saved. */
export function KeyForm({
  cards,
  saving,
  change,
  setKey,
  apiKey,
  entry,
  checks,
  name,
  model,
  embedded,
  teamId,
  canSave,
  onCancel,
  onSave,
}: {
  cards: CardsDraft
  saving: boolean
  change: (next: CardsDraft) => void
  setKey: (key: string) => void
  apiKey: string
  entry?: ConnectAiProvider
  checks: ReturnType<typeof useConnectionChecks>
  name: string
  model: string
  embedded?: LocalEngine['profiles'][number]
  teamId?: string
  canSave: boolean
  onCancel: () => void
  onSave: () => void
}) {
  const bots = useBotsOn(teamId, embedded?.runtimeId)
  const conflict = entry && keyIssuerMessage(entry.id, entry.name, apiKey)

  return (
    <div className="max-w-xl space-y-4">
      <ConnectionFields
        {...{ cards, saving, change, setKey, entry, apiKey }}
        invalid={Boolean(conflict)}
      />
      {conflict && (
        <p role="alert" className="flex items-start gap-1.5 text-xs leading-5 text-error">
          <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {conflict}
        </p>
      )}
      {entry?.id === 'vercel-ai-gateway' && <VercelTokenPassNotice />}
      {entry?.keysUrl && (
        <a
          href={entry.keysUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="flex w-fit items-center gap-1.5 text-xs text-secondary hover:text-main hover:underline"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          {t('Where do I get the key?')}
        </a>
      )}
      <ConnectionChecks
        checks={checks}
        name={name}
        model={model}
        fixedModel={embedded?.model}
        fixedVisible={!embedded?.models || embedded.models.includes(embedded.model)}
        saving={saving}
        blocked={Boolean(conflict)}
        other={cards.selected === 'other'}
        choose={(next) => change({ ...cards, model: next })}
      />
      {embedded && bots.length > 0 && (
        <p className="text-xs text-secondary">
          {t('These Bots switch to the new key when you save: {bots}', {
            bots: bots.join(', '),
          })}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
          {t('Cancel')}
        </Button>
        <Button
          size="sm"
          type="button"
          disabled={!canSave || saving || Boolean(conflict)}
          onClick={onSave}
        >
          {saving ? t('Saving…') : embedded ? t('Save') : t('Connect')}
        </Button>
      </div>
    </div>
  )
}
