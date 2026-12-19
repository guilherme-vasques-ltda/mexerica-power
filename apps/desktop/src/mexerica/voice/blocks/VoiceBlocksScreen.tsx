import { useState, useSyncExternalStore } from 'react'

import { GlobalDictationCard } from '../GlobalDictationCard'
import { TranscriptionSettings } from '../TranscriptionSettings'
import { useVoiceCost } from '../use-voice-cost'

import { AudioToolsBlock } from './AudioToolsBlock'
import { BotVoicesRow } from './BotVoicesRow'
import { ConnectedAccounts } from './ConnectedAccounts'
import { CostLine } from './CostLine'
import { DictationBlock } from './DictationBlock'
import { LiveCallBlock } from './LiveCallBlock'
import { ReadAloudBlock } from './ReadAloudBlock'
import { VoiceCostCard } from './VoiceCostCard'
import { deviceVoiceStore } from './voice-blocks'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { ReactNode } from 'react'

/**
 * Settings > Voice in five blocks, each tied to one button the person knows and each working with
 * nothing to set up, then the accounts whose keys serve them all.
 */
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

  return (
    <div>
      {intro}
      <DictationBlock userId={userId} voice={voice} keys={keys} />
      <CostLine block="dictation" cost={cost} />
      <GlobalDictationCard teamId={teamId} />
      <ReadAloudBlock userId={userId} voice={voice} keys={keys} deviceVoices={deviceVoices} />
      <CostLine block="readAloud" cost={cost} />
      <LiveCallBlock userId={userId} voice={voice} keys={keys} />
      <CostLine block="live" cost={cost} />
      {voice.botVoice && <BotVoicesRow />}
      <TranscriptionSettings userId={userId} block />
      {cost?.blocks.transcription.uses ? <CostLine block="transcription" cost={cost} /> : null}
      <AudioToolsBlock userId={userId} teamId={teamId} offer={voice.audioTools} keys={keys} />
      {voice.audioTools && <CostLine block="audioTools" cost={cost} />}
      {cost && <VoiceCostCard userId={userId} cost={cost} />}
      <ConnectedAccounts userId={userId} voice={voice} />
      {removable}
    </div>
  )
}
