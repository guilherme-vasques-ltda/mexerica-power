import { useMutation, useQuery } from '@tanstack/react-query'
import { Mic } from 'lucide-react'

import { Button } from '../../../components/ui/button'
import { toast } from '../../../components/ui/toast'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { dictationAudioText } from '../dictation-audio'
import { dictationChoices } from '../dictation-offer'
import { useLocalDictationOn } from '../local-dictation'
import { LocalDictationSetting } from '../LocalDictationSetting'
import { MuseTermsCard } from '../MuseTerms'
import { SettingsCard } from '../SettingsCard'
import { useLegacyDictationSelection, useModelSelection } from '../use-model-selection'
import { useTranscriptionKeysQuery, voiceKey } from '../use-voice'
import { VoiceToTextSetting } from '../VoiceToTextSetting'
import { currentVoiceToTextAccount, voiceToTextProvider } from '../voice-to-text'

import { VoiceOptionLines } from './VoiceTag'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { SavedKey } from '../saved-keys'

/** The microphone in the message box: standard dictation works with nothing to set up. */
export function DictationBlock({
  userId,
  voice,
  keys,
  scoped = false,
}: {
  userId: string
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  scoped?: boolean
}) {
  const offered = voice.dictation?.providers ?? []
  // Deepgram dictates with the key saved once for transcription, read from that vault.
  const saved = useTranscriptionKeysQuery(
    userId,
    offered.includes('deepgram') ||
      Boolean(voice.modelCatalog?.stt.some((entry) => entry.provider === 'deepgram')),
  ).data
  const deepgram = (saved ?? []).filter(
    (key): key is SavedKey<'deepgram'> => key.provider === 'deepgram',
  )
  const all = keys || saved ? [...(keys ?? []), ...deepgram] : undefined
  const account = currentVoiceToTextAccount(userId)
  const local = useLocalDictationOn(account)
  const pick = useModelSelection(account, 'stt')
  const legacy = useLegacyDictationSelection(account)
  const selected = pick?.provider ?? legacy ?? voiceToTextProvider(null, voice, all)
  const museOffered =
    offered.includes('meta') ||
    Boolean(voice.modelCatalog?.stt.some(({ provider }) => provider === 'meta'))

  const service = (
    <>
      <VoiceToTextSetting
        userId={userId}
        voice={voice}
        keys={all}
        label={scoped ? t('Service') : t('Who turns your speech into text')}
        inline={scoped}
        providerNote={(provider) =>
          (provider !== 'openrouter' && provider !== 'vercel' && dictationAudioText(provider)) ||
          t(
            'When you dictate with your own key, this server sends the recording to the provider, who may charge you.',
          )
        }
      />
      {!voice.modelCatalog && (
        <div className={scoped ? 'py-2' : 'px-4 py-3'}>
          <VoiceOptionLines
            standard={{ name: t('Standard dictation'), tag: t('Included') }}
            providers={dictationChoices(voice)}
            keys={all}
            note={(provider) =>
              provider === 'openrouter' || provider === 'vercel'
                ? null
                : dictationAudioText(provider)
            }
          />
        </div>
      )}
      {selected === 'meta' && museOffered ? (
        <MuseTermsCard userId={userId} />
      ) : (
        (museOffered || keys?.some((key) => key.provider === 'meta') || selected === 'meta') && (
          <MuseWithdrawal userId={userId} offered={museOffered} />
        )
      )}
    </>
  )
  const content = (
    <>
      <LocalDictationSetting account={account} />
      {!local && service}
    </>
  )

  if (scoped)
    return (
      <section className="mt-5 space-y-3 border-t border-line-control py-4">
        <h3 className="flex items-center gap-2 text-[15px] font-semibold text-primary">
          <Mic aria-hidden className="size-4" />
          {t('Dictation · speech to text (STT)')}
        </h3>
        <p className="text-[13px] leading-[1.45] text-secondary">
          {t(
            'In any conversation, use the microphone and speak instead of typing. Review the text in the message box before sending.',
          )}
        </p>
        {content}
      </section>
    )

  return (
    <SettingsCard
      title={t('Dictation (microphone)')}
      description={t(
        'Use the microphone in a chat to turn your speech into text before you send it.',
      )}
    >
      {content}
    </SettingsCard>
  )
}

function MuseWithdrawal({ userId, offered }: { userId: string; offered: boolean }) {
  const queryKey = [...voiceKey(userId), 'muse-terms']
  const terms = useQuery(
    { queryKey, queryFn: () => window.api.mexericaMuseTerms(), enabled: offered, retry: false },
    queryClient,
  )
  const revoke = useMutation(
    {
      mutationFn: () => window.api.mexericaRevokeMuseTerms(),
      networkMode: 'always',
      onSuccess: (answer) => queryClient.setQueryData(queryKey, answer),
      onError: (error) =>
        toast.apiError(t('Could not withdraw acceptance'), error, {
          fallback: t('Something went wrong'),
        }),
    },
    queryClient,
  )

  if (!revoke.isSuccess && !terms.data?.accepted && offered && !terms.isError) return null

  return (
    <div className="space-y-1.5 px-4 pb-3">
      <p className="text-[12px] text-secondary">{t('Notice about Meta for Muse')}</p>
      {revoke.isSuccess ? (
        <p role="status" className="text-[12px] text-secondary">
          {t('Muse dictation stays off until you accept.')}
        </p>
      ) : (
        <Button
          size="xs"
          variant="secondary"
          disabled={revoke.isPending}
          onClick={() => revoke.mutate()}
        >
          {t('Withdraw acceptance')}
        </Button>
      )}
    </div>
  )
}
