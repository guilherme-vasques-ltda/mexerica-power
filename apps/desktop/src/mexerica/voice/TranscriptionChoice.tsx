import { AppSelect } from '../../components/ui/select'
import { Switch } from '../../components/ui/Switch'
import { t } from '../../i18n'

import { SettingsRow } from './SettingsCard'
import { TRANSCRIPTION_NAMES, retentionText } from './transcription-names'
import { useTranscriptionPreference, useTranscriptionPreferenceChange } from './use-voice'

import type { SavedKey } from './saved-keys'
import type {
  TranscriptionChoiceOffer,
  TranscriptionProvider,
  TranscriptionSource,
} from './transcription'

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
}: {
  userId: string
  choice: TranscriptionChoiceOffer
  keys: SavedKey<TranscriptionProvider>[] | undefined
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
            options={providers.map((provider) => ({
              value: provider,
              label: TRANSCRIPTION_NAMES[provider],
            }))}
            disabled={change.isPending}
            onValueChange={(value) => change.mutate({ provider: value as TranscriptionProvider })}
            ariaLabel={t('Who transcribes')}
          />
        }
      >
        {picked && <p className="text-[12px] text-tertiary">{retentionText(picked)}</p>}
        {!picked && (
          <p role="status" className="text-[12px] text-warning">
            {t('The provider you picked is not offered on this server. Pick another one.')}
          </p>
        )}
        {keyMissing && (
          <p role="status" className="text-[12px] text-warning">
            {t('Save your Deepgram key in Connected accounts. Until then, nothing is transcribed.')}
          </p>
        )}
        {picked === 'deepgram' && choice.sources.includes('whatsapp') && (
          <p className="text-[12px] text-tertiary">
            {t(
              'On WhatsApp, Deepgram transcribes only audio and video your Bot keeps in its files.',
            )}
          </p>
        )}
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
