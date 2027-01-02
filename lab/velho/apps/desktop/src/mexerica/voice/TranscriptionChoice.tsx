import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { LabeledVoiceSwitch } from './blocks/BotAreaEditor'
import { VoiceField } from './blocks/BotVoiceFields'
import { SettingsRow } from './SettingsCard'
import { TRANSCRIPTION_NAMES, retentionText } from './transcription-names'
import { useTranscriptionPreference, useTranscriptionPreferenceChange } from './use-voice'

import type { SavedKey } from './saved-keys'
import type {
  TranscriptionChoiceOffer,
  TranscriptionProvider,
  TranscriptionSource,
} from './transcription'
import type { ReactNode } from 'react'

const sourceText = (source: TranscriptionSource) =>
  ({
    whatsapp: {
      label: t('WhatsApp'),
      description: t('Audio and video messages your Bots receive on WhatsApp.'),
    },
    files: {
      label: t('Files in chats'),
      description: t('Audio and video files you or a Bot send in a chat.'),
    },
    meetings: {
      label: t('Meetings'),
      description: t(
        'When off, your Bots do not join meetings. When on, everyone in the meeting is told the Bot is there.',
      ),
    },
  })[source]

/** The provider a person picks and the sources that may send audio and video (MEP-944). */
export function TranscriptionChoice({
  userId,
  choice,
  keys,
  scoped = false,
  permissions,
}: {
  userId: string
  choice: TranscriptionChoiceOffer
  keys: SavedKey<TranscriptionProvider>[] | undefined
  scoped?: boolean
  permissions?: ReactNode
}) {
  const state = useTranscriptionPreference(userId, true)
  const change = useTranscriptionPreferenceChange(userId)
  const saved = state.data?.preference
  const providers = choice.providers.filter(
    (provider) => !state.data || state.data.providers.includes(provider),
  )
  const picked = providers.find((provider) => provider === saved?.provider)
  const keyMissing =
    picked === 'deepgram' &&
    !keys?.some((key) => key.provider === 'deepgram' && key.status === 'ok')

  if (state.isError)
    return (
      <p role="status" className="px-4 py-3 text-[12px] text-error">
        {t('Could not load your transcription choice.')}
      </p>
    )
  if (!saved) return null
  const options = providers.map((provider) => ({
    value: provider,
    label: TRANSCRIPTION_NAMES[provider],
  }))
  const choose = (value: string) => change.mutate({ provider: value as TranscriptionProvider })
  const notices = (
    <>
      {picked && <p className="text-[12px] text-secondary">{retentionText(picked)}</p>}
      {!picked && (
        <p role="status" className="text-[12px] text-warning">
          {t('The provider you picked is not offered on this server. Pick another one.')}
        </p>
      )}
      {keyMissing && (
        <p role="status" className="text-[12px] text-warning">
          {t('Save your Deepgram key under Add connection. Until then, nothing is transcribed.')}
        </p>
      )}
      {picked === 'deepgram' && choice.sources.includes('whatsapp') && (
        <p className="text-[12px] text-secondary">
          {t('On WhatsApp, Deepgram transcribes only audio and video your Bot keeps in its files.')}
        </p>
      )}
    </>
  )

  if (scoped)
    return (
      <div className="space-y-4">
        <div className="grid gap-3 @[420px]:grid-cols-2">
          <VoiceField
            label={t('Service')}
            value={picked ?? ''}
            options={options}
            pick={choose}
            disabled={change.isPending}
          />
          {picked === 'mamute' && (
            <div className="flex flex-col gap-1">
              <span className="text-[13px] font-semibold text-primary">{t('Model')}</span>
              <p className="flex min-h-9 items-center rounded-lg border border-line-control px-3 text-[14px] text-primary">
                {t('Mamute default')}
              </p>
            </div>
          )}
        </div>
        <p className="text-[13px] leading-[1.45] text-secondary">
          {t(
            'The service receives only the files you authorize. It may keep the content and charge for use. The service and sources apply to your account.',
          )}
        </p>
        {notices}
        {permissions}
        {choice.sources.length > 0 && (
          <section className="border-t border-line-control pt-4">
            <h3 className="text-[15px] font-semibold text-primary">
              {t('Where to allow transcription')}
            </h3>
            {(['files', 'whatsapp', 'meetings'] as const)
              .filter((source) => choice.sources.includes(source))
              .map((source) => (
                <div
                  key={source}
                  className="flex items-center justify-between gap-3 border-b border-line-control py-3 last:border-0"
                >
                  <div>
                    <p className="text-[14px] font-semibold text-primary">
                      {sourceText(source).label}
                    </p>
                    <p className="max-w-[55ch] text-[13px] leading-[1.45] text-secondary">
                      {sourceText(source).description}
                    </p>
                  </div>
                  <LabeledVoiceSwitch
                    checked={saved.sources[source]}
                    disabled={change.isPending}
                    label={sourceText(source).label}
                    onChange={(on) => change.mutate({ sources: { [source]: on } })}
                  />
                </div>
              ))}
          </section>
        )}
      </div>
    )

  return (
    <>
      <SettingsRow
        label={t('Who transcribes')}
        description={t(
          'Mamute is the standard choice and may use the minutes this server includes. Deepgram uses only your own Deepgram account.',
        )}
        control={
          <AppSelect
            size="sm"
            className="w-48"
            value={picked ?? ''}
            options={options}
            disabled={change.isPending}
            onValueChange={choose}
            ariaLabel={t('Who transcribes')}
          />
        }
      >
        {notices}
      </SettingsRow>
      {choice.sources.map((source) => (
        <SettingsRow
          key={source}
          label={sourceText(source).label}
          description={sourceText(source).description}
          control={
            <Switch
              checked={saved.sources[source]}
              disabled={change.isPending}
              label={sourceText(source).label}
              onChange={(on) => change.mutate({ sources: { [source]: on } })}
            />
          }
        />
      ))}
    </>
  )
}
