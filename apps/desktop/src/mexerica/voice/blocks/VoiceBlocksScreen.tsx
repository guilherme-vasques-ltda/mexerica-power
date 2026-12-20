import { Tabs } from '@base-ui/react/tabs'
import { AudioLines, Languages, Phone } from 'lucide-react'
import { useId, useState, useSyncExternalStore } from 'react'

import { t } from '../../../i18n'
import { GlobalDictationCard } from '../GlobalDictationCard'
import { stopVoiceSample } from '../preview-turn'
import { TranscriptionSettings } from '../TranscriptionSettings'
import { useVoiceCost } from '../use-voice-cost'

import { AudioToolsBlock } from './AudioToolsBlock'
import { BotVoiceWorkspace } from './BotVoiceWorkspace'
import { BotVoicesRow } from './BotVoicesRow'
import { ConnectedAccounts } from './ConnectedAccounts'
import { CostLine } from './CostLine'
import { DictationBlock } from './DictationBlock'
import { LiveCallBlock } from './LiveCallBlock'
import { ReadAloudBlock } from './ReadAloudBlock'
import { deviceVoiceStore } from './voice-blocks'
import { CapStatus, VoiceCostCard } from './VoiceCostCard'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { VoiceTab } from './BotVoiceWorkspace'
import type { ReactNode } from 'react'

const tabClass =
  'flex shrink-0 items-center gap-2 whitespace-nowrap border-b-2 border-transparent px-1 py-3 ' +
  'text-[14px] font-medium text-secondary hover:text-primary aria-selected:border-action-primary ' +
  'aria-selected:text-link focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-line-focus'
const panelClass = 'outline-none focus-visible:ring-2 focus-visible:ring-line-focus'

function AccountDefault({
  scoped,
  children,
  onToggle,
}: {
  scoped: boolean
  children: ReactNode
  onToggle?: (open: boolean) => void
}) {
  if (!scoped) return <>{children}</>

  return (
    <details
      className="mt-3 rounded-xl border border-line-control bg-surface-raised"
      onToggle={(event) => {
        const { open } = event.currentTarget

        if (!open) stopVoiceSample()
        onToggle?.(open)
      }}
    >
      <summary className="cursor-pointer px-4 py-3 text-[13px] font-semibold text-primary">
        {t('My usual voice')}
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
  const liveCostId = useId()
  const [tab, setTab] = useState<VoiceTab>('reading')
  const [accountLiveOpen, setAccountLiveOpen] = useState(false)
  const scoped = Boolean(teamId && voice.botVoiceAreas)
  const reading = (
    <>
      <AccountDefault scoped={scoped}>
        <ReadAloudBlock userId={userId} voice={voice} keys={keys} deviceVoices={deviceVoices} />
      </AccountDefault>
      <CostLine block="readAloud" cost={cost} />
      <DictationBlock userId={userId} voice={voice} keys={keys} />
      <CostLine block="dictation" cost={cost} />
      <GlobalDictationCard />
    </>
  )
  const live = (
    <>
      <AccountDefault scoped={scoped} onToggle={setAccountLiveOpen}>
        <LiveCallBlock
          userId={userId}
          voice={voice}
          keys={keys}
          active={tab === 'live' && (!scoped || accountLiveOpen)}
        />
      </AccountDefault>
      <CostLine block="live" cost={cost} />
    </>
  )
  const transcription = (
    <>
      <TranscriptionSettings userId={userId} block />
      {cost?.blocks.transcription.uses ? <CostLine block="transcription" cost={cost} /> : null}
    </>
  )

  return (
    <div className="min-w-0">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[22px] font-semibold text-primary">{t('Bot voice')}</h1>
          <p className="mt-1 max-w-prose text-[13px] text-secondary">
            {t('Choose how your Bots speak and what they can do with audio.')}
          </p>
        </div>
        <ConnectedAccounts userId={userId} voice={voice} removable={removable} />
      </header>
      <Tabs.Root
        value={tab}
        onValueChange={(next: unknown) => {
          if (next !== 'reading' && next !== 'live' && next !== 'transcription') return
          if (next !== 'reading') stopVoiceSample()
          setTab(next)
        }}
      >
        <Tabs.List
          aria-label={t('Voice settings')}
          className="scrollbar-thin flex gap-4 overflow-x-auto pb-1"
        >
          <Tabs.Tab value="reading" className={tabClass}>
            <AudioLines aria-hidden className="size-4" />
            {t('Reading and dictation')}
          </Tabs.Tab>
          <Tabs.Tab value="live" className={tabClass} aria-describedby={liveCostId}>
            <Phone aria-hidden className="size-4" />
            {t('Live voice')}
            <span id={liveCostId} aria-hidden className="text-[12px] text-warning">
              {t('costs more')}
            </span>
          </Tabs.Tab>
          <Tabs.Tab value="transcription" className={tabClass}>
            <Languages aria-hidden className="size-4" />
            {t('Transcription and translation')}
          </Tabs.Tab>
        </Tabs.List>
        <div className="mt-4">
          {intro}
          {cost && (cost.cap.state === 'near' || cost.cap.state === 'reached') && (
            <p className="text-[12px]">
              <CapStatus cost={cost} />
            </p>
          )}
        </div>
        {teamId && voice.botVoiceAreas ? (
          <BotVoiceWorkspace
            key={teamId}
            userId={userId}
            teamId={teamId}
            offer={voice.botVoiceAreas}
            voice={voice}
            keys={keys}
            current={tab}
            panelClass={panelClass}
            reading={reading}
            live={live}
            transcription={transcription}
          />
        ) : (
          <>
            <Tabs.Panel value="reading" className={panelClass} keepMounted>
              {reading}
            </Tabs.Panel>
            <Tabs.Panel value="live" className={panelClass} keepMounted>
              {live}
            </Tabs.Panel>
            <Tabs.Panel value="transcription" className={panelClass} keepMounted>
              {transcription}
            </Tabs.Panel>
          </>
        )}
      </Tabs.Root>
      {voice.botVoice && !scoped && <BotVoicesRow />}
      <AudioToolsBlock userId={userId} teamId={teamId} offer={voice.audioTools} keys={keys} />
      {voice.audioTools && <CostLine block="audioTools" cost={cost} />}
      {cost && <VoiceCostCard userId={userId} cost={cost} />}
    </div>
  )
}
