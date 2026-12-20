import { ChevronDown } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'

import { t } from '../../../i18n'
import { approxUsd } from '../cost'
import { GlobalDictationCard } from '../GlobalDictationCard'
import { ReadAloudSetting } from '../ReadAloudSetting'
import { SettingsCard } from '../SettingsCard'
import { TranscriptionSettings } from '../TranscriptionSettings'
import { useVoiceCost } from '../use-voice-cost'
import { VoiceToTextSetting } from '../VoiceToTextSetting'

import { AudioToolsBlock } from './AudioToolsBlock'
import { BotVoicesRow } from './BotVoicesRow'
import { ConnectedAccounts } from './ConnectedAccounts'
import { CostLine } from './CostLine'
import { DictationBlock, useDictationKeys } from './DictationBlock'
import { LiveCallBlock } from './LiveCallBlock'
import { ReadAloudBlock } from './ReadAloudBlock'
import { CapStatus, VoiceCostCard } from './VoiceCostCard'
import { deviceVoiceStore } from './voice-blocks'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { ReactNode } from 'react'

function VoiceDetails({
  title,
  hint,
  children,
}: {
  title: string
  hint: ReactNode
  children: ReactNode
}) {
  return (
    <details className="group mt-3">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-xl border border-line-control/60 bg-surface/40 px-4 py-3 hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus">
        <span className="flex-1">
          <span className="block text-[13px] font-semibold text-main">{title}</span>
          <span className="mt-0.5 block text-[12px] tabular-nums text-tertiary">{hint}</span>
        </span>
        <ChevronDown aria-hidden className="size-4 shrink-0 text-tertiary group-open:rotate-180" />
      </summary>
      {children}
    </details>
  )
}

export function VoiceBlocksScreen({
  userId,
  teamId,
  voice,
  keys,
  intro,
  removable,
}: {
  userId: string
  teamId: string | undefined
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  intro: ReactNode
  /** Keys saved while voice was on, where this server now takes none: only to remove them. */
  removable: ReactNode
}) {
  const [voices] = useState(() =>
    deviceVoiceStore(typeof window === 'undefined' ? undefined : window.speechSynthesis),
  )
  const deviceVoices = useSyncExternalStore(voices.subscribe, voices.count, () => null)
  const read = useVoiceCost(userId, Boolean(voice.cost))
  const cost = voice.cost ? read : undefined
  const dictationKeys = useDictationKeys(userId, voice, keys)

  return (
    <div>
      {intro}
      <SettingsCard title={t('Conversations')}>
        <VoiceToTextSetting
          userId={userId}
          voice={voice}
          keys={dictationKeys}
          label={t('Dictation')}
        />
        <ReadAloudSetting
          userId={userId}
          providers={voice.tts}
          choices={voice.speechVoices}
          keys={keys}
        />
        {deviceVoices === 0 && (
          <p role="status" className="px-4 py-3 text-[12px] text-warning">
            {t(
              'This computer has no voice installed, so the listen button stays silent. Install a voice in the system settings to hear the replies.',
            )}
          </p>
        )}
      </SettingsCard>
      <GlobalDictationCard />
      {voice.botVoice && <BotVoicesRow />}
      {cost && (
        <VoiceDetails
          title={t('Use and cost this month')}
          hint={
            cost.cap.usd === null ? (
              <>
                {cost.estimateUsd === null ? t('No estimate') : approxUsd(cost.estimateUsd)} ·{' '}
                {t('No cap')}
              </>
            ) : (
              <CapStatus cost={cost} />
            )
          }
        >
          <VoiceCostCard userId={userId} cost={cost} />
        </VoiceDetails>
      )}
      <VoiceDetails
        title={t('Advanced')}
        hint={[t('Providers'), t('Live voice'), t('Transcription'), t('Audio tools')].join(' · ')}
      >
        <DictationBlock userId={userId} voice={voice} keys={dictationKeys} />
        <CostLine block="dictation" cost={cost} />
        <ReadAloudBlock voice={voice} keys={keys} />
        <CostLine block="readAloud" cost={cost} />
        <LiveCallBlock userId={userId} voice={voice} keys={keys} />
        <CostLine block="live" cost={cost} />
        <TranscriptionSettings userId={userId} block />
        {cost?.blocks.transcription.uses ? <CostLine block="transcription" cost={cost} /> : null}
        <AudioToolsBlock userId={userId} teamId={teamId} offer={voice.audioTools} keys={keys} />
        {voice.audioTools && <CostLine block="audioTools" cost={cost} />}
        <ConnectedAccounts userId={userId} voice={voice} />
        {removable}
      </VoiceDetails>
    </div>
  )
}
