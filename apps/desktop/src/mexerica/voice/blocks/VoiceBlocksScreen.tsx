import { useState, useSyncExternalStore } from 'react'

import { GlobalDictationCard } from '../GlobalDictationCard'
import { TranscriptionSettings } from '../TranscriptionSettings'

import { AudioToolsBlock } from './AudioToolsBlock'
import { BotVoicesRow } from './BotVoicesRow'
import { ConnectedAccounts } from './ConnectedAccounts'
import { DictationBlock } from './DictationBlock'
import { LiveCallBlock } from './LiveCallBlock'
import { ReadAloudBlock } from './ReadAloudBlock'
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

  return (
    <div>
      {intro}
      <DictationBlock userId={userId} voice={voice} keys={keys} />
      <GlobalDictationCard teamId={teamId} />
      <ReadAloudBlock userId={userId} voice={voice} keys={keys} deviceVoices={deviceVoices} />
      <LiveCallBlock userId={userId} voice={voice} keys={keys} />
      {voice.botVoice && <BotVoicesRow />}
      <TranscriptionSettings userId={userId} block />
      <AudioToolsBlock userId={userId} teamId={teamId} offer={voice.audioTools} keys={keys} />
      <ConnectedAccounts userId={userId} voice={voice} />
      {removable}
    </div>
  )
}
