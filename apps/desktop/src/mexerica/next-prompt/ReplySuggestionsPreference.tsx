import { useId } from 'react'

import { Button } from '../../components/ui/button'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'
import { requestSettingsSection } from '../settings-link/openSettings'

import { useShowsNextPrompt } from './preference'
import { useReplySwitch } from './replies'
import { ReplySettings } from './ReplySettings'

/** Appearance group: suggested replies in the person's Bot chats. On until they turn it off. */
export function ReplySuggestionsPreference({
  teamId,
  teamName,
}: {
  teamId: string | undefined
  teamName?: string
}) {
  const hintId = useId()
  const shows = useShowsNextPrompt()
  const { userId, query, value, saving, set } = useReplySwitch(teamId)
  const description = t('Suggest up to three replies after a Bot writes to you.')

  if (!userId || !teamId) return null
  if (!value && query.isError)
    return (
      <LoadFailed
        message={t('Could not load this setting.')}
        onRetry={() => void query.refetch()}
      />
    )
  if (query.isPending)
    return (
      <p role="status" className="mt-8 text-xs text-secondary">
        {t('Loading…')}
      </p>
    )
  if (!value) return null

  return (
    <fieldset className="mt-8" aria-describedby={hintId}>
      <legend className="mb-1.5 text-[12.5px] font-medium text-secondary">
        {t('Suggested replies')}
      </legend>
      <div className="flex items-center justify-between gap-4">
        <span className="text-[13px] text-main">{description}</span>
        <Switch
          label={description}
          checked={value.enabled}
          disabled={saving}
          onChange={(next) => void set(next).catch(() => null)}
        />
      </div>
      <p id={hintId} className="mt-1 text-[12px] text-tertiary">
        {t(
          'Suggestions are written by the AI you connected with your key, and count toward its use. Choosing one only fills the message box.',
        )}
      </p>
      {value.ai !== 'ready' && (
        <div className="mt-2 flex items-center justify-between gap-4">
          <p className="text-[12px] text-secondary">
            {value.ai === 'unsupported'
              ? t(
                  'Suggestions do not use subscription plans yet. To get them, connect an AI with a key.',
                )
              : t('No AI is connected on your computer yet.')}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => requestSettingsSection('device.connectAi')}
          >
            {t('Connect an AI')}
          </Button>
        </div>
      )}
      {value.enabled && value.preferences && (
        <div className="mt-4 border-t border-line-control pt-4">
          {teamName && (
            <p className="break-words text-[12.5px] font-medium text-secondary">
              {t('Team')} · <bdi>{teamName}</bdi>
            </p>
          )}
          <ReplySettings
            key={JSON.stringify([teamId, userId])}
            saved={value.preferences}
            models={value.models ?? []}
            decisionModels={value.decisionModels}
            saving={saving}
            onSave={set}
          />
        </div>
      )}
      {value.enabled && !shows && (
        <p className="mt-1 text-[12px] text-secondary">
          {t('Suggestions are hidden on this device by the option above.')}
        </p>
      )}
    </fieldset>
  )
}
