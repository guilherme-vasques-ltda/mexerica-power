import { Tabs } from '@base-ui/react/tabs'
import { AudioLines, Languages, Phone, SlidersHorizontal } from 'lucide-react'
import { useId, useState, useSyncExternalStore } from 'react'

import { t } from '../../../i18n'
import { ShowOnScreenCard } from '../../show-on-screen/ShowOnScreenCard'
import { GlobalDictationCard } from '../GlobalDictationCard'
import { MicrophoneSetting } from '../MicrophoneSetting'
import { stopVoiceSample } from '../preview-turn'
import { TranscriptionSettings } from '../TranscriptionSettings'
import { useVoiceCost } from '../use-voice-cost'

import { AudioToolsBlock } from './AudioToolsBlock'
import { BotVoicesRow } from './BotVoicesRow'
import { BotVoiceWorkspace } from './BotVoiceWorkspace'
import { ConnectedAccounts } from './ConnectedAccounts'
import { CostLine } from './CostLine'
import { DictationBlock } from './DictationBlock'
import { LiveCallBlock } from './LiveCallBlock'
import { ReadAloudBlock } from './ReadAloudBlock'
import { deviceVoiceStore } from './voice-blocks'
import { CapStatus, VoiceCostCard } from './VoiceCostCard'

import type { VoiceCapabilities, VoiceKey } from '../contract'
import type { VoiceTab } from './BotVoiceWorkspace'
import type { ConnectionDialog } from './ConnectedAccounts'
import type { ReactNode } from 'react'

const tabClass =
  'flex min-h-12 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 border-transparent py-3 ' +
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
  onOpenBots,
  botCardRef,
  canConnectElevenLabs,
}: {
  userId: string
  teamId: string | undefined
  voice: VoiceCapabilities
  keys: VoiceKey[] | undefined
  intro: ReactNode
  /** Keys saved while voice was on, where this server now takes none: only to remove them. */
  removable: ReactNode
  onOpenBots?: () => void
  botCardRef?: (card: HTMLButtonElement | null) => void
  canConnectElevenLabs?: boolean
}) {
  const [voices] = useState(() =>
    deviceVoiceStore(typeof window === 'undefined' ? undefined : window.speechSynthesis),
  )
  const deviceVoices = useSyncExternalStore(voices.subscribe, voices.count, () => null)
  const read = useVoiceCost(userId, Boolean(voice.cost))
  const cost = voice.cost ? read : undefined
  const liveCostId = useId()
  const [tab, setTab] = useState<VoiceTab | 'audio'>('reading')
  const [accountLiveOpen, setAccountLiveOpen] = useState(false)
  const [connection, setConnection] = useState<ConnectionDialog>({ open: false })
  const scoped = Boolean(teamId && voice.botVoiceAreas)
  const reading = (
    <>
      {scoped && <DictationBlock scoped userId={userId} voice={voice} keys={keys} />}
      {scoped && <CostLine block="dictation" cost={cost} />}
      <AccountDefault scoped={scoped}>
        <ReadAloudBlock userId={userId} voice={voice} keys={keys} deviceVoices={deviceVoices} />
      </AccountDefault>
      <CostLine block="readAloud" cost={cost} />
      {!scoped && <DictationBlock userId={userId} voice={voice} keys={keys} />}
      {!scoped && <CostLine block="dictation" cost={cost} />}
      {scoped ? (
        <details className="border-t border-line-control pt-3">
          <summary className="cursor-pointer text-[13px] font-semibold text-primary">
            {t('Dictation in other apps')}
          </summary>
          <GlobalDictationCard />
        </details>
      ) : (
        <GlobalDictationCard />
      )}
      <ShowOnScreenCard />
      {voice.botVoice && !scoped && <BotVoicesRow onOpen={onOpenBots} buttonRef={botCardRef} />}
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
  const transcription = (permissions: ReactNode = null) => (
    <>
      <TranscriptionSettings userId={userId} block scoped={scoped} permissions={permissions} />
      {cost?.blocks.transcription.uses ? <CostLine block="transcription" cost={cost} /> : null}
    </>
  )
  const spendStatus = cost && (cost.cap.state === 'near' || cost.cap.state === 'reached') && (
    <p className="mt-3 text-[12px]">
      <CapStatus cost={cost} />
    </p>
  )
  const audioTools = (
    <>
      <AudioToolsBlock
        userId={userId}
        teamId={teamId}
        offer={voice.audioTools}
        keys={keys}
        onConnectElevenLabs={
          canConnectElevenLabs
            ? () => setConnection({ open: true, selected: 'elevenlabs', fromAudioTools: true })
            : undefined
        }
      />
      {voice.audioTools && <CostLine block="audioTools" cost={cost} />}
    </>
  )

  return (
    <div className="min-w-0 @container">
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 basis-72">
          <h1 className="text-[25px] font-bold leading-tight tracking-tight text-primary">
            {t('Voice settings')}
          </h1>
          <div className="mt-1.5 max-w-prose">{intro}</div>
        </div>
        <ConnectedAccounts
          userId={userId}
          voice={voice}
          removable={removable}
          showMarks={scoped}
          connection={connection}
          setConnection={setConnection}
        />
      </header>
      <MicrophoneSetting />
      <Tabs.Root
        className="mt-6"
        value={tab}
        onValueChange={(next: unknown) => {
          if (next !== 'reading' && next !== 'live' && next !== 'transcription' && next !== 'audio')
            return
          stopVoiceSample()
          setTab(next)
        }}
      >
        <Tabs.List
          aria-label={t('Voice settings')}
          className="flex flex-wrap gap-x-4 border-b border-line-control @[480px]:grid @[480px]:grid-cols-2 @[740px]:flex @[740px]:gap-x-6"
        >
          <Tabs.Tab value="reading" className={tabClass}>
            <AudioLines aria-hidden className="size-4" />
            {t('Reading and dictation')}
          </Tabs.Tab>
          <Tabs.Tab value="live" className={tabClass} aria-describedby={liveCostId}>
            <Phone aria-hidden className="size-4" />
            {t('Live voice')}
            <span id={liveCostId} aria-hidden className="text-[12px] font-bold text-link">
              {t('costs more')}
            </span>
          </Tabs.Tab>
          <Tabs.Tab value="transcription" className={tabClass}>
            <Languages aria-hidden className="size-4" />
            {t('Transcription and translation')}
          </Tabs.Tab>
          <Tabs.Tab value="audio" className={tabClass}>
            <SlidersHorizontal aria-hidden className="size-4" />
            {t('Audio tools')}
          </Tabs.Tab>
        </Tabs.List>
        {spendStatus}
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
              {transcription()}
            </Tabs.Panel>
          </>
        )}
        <Tabs.Panel value="audio" className={panelClass} keepMounted>
          {audioTools}
        </Tabs.Panel>
      </Tabs.Root>
      {cost && (
        <details className="mt-6 border-t border-line-control pt-3">
          <summary className="cursor-pointer text-[13px] font-semibold text-primary">
            {t('Voice use this month')}
          </summary>
          <VoiceCostCard userId={userId} cost={cost} />
        </details>
      )}
    </div>
  )
}
