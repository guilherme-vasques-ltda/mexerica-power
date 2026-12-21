import { Tabs } from '@base-ui/react/tabs'
import { useQuery } from '@tanstack/react-query'
import clsx from 'clsx'
import { Check, ChevronLeft, ChevronRight, Users } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../../components/agent/AgentAvatar'
import { Avatar } from '../../../components/Avatar'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { queryClient } from '../../../lib/query/client'
import { ownsVoiceBot, useVoiceBots } from '../own-voice-bots'
import { voiceLabel } from '../speech-voices'
import { useBotAreaList } from '../use-bot-voice-areas'
import { useTranscriptionCapabilities, useTranscriptionPreference, voiceKey } from '../use-voice'

import { LiveScope, ReadScope, ToolScope } from './BotVoiceScopes'

import type { Area, Values, View } from '../../../../shared/mexerica/voice/bot-voice-areas'
import type { AgentConversation } from '../../../api/agent-types'
import type { parseSpeechVoices } from '../speech-voices'
import type { ScopeProps } from './BotVoiceScopes'
import type { ReactNode } from 'react'

const areaByTab = { reading: 'readAloud', live: 'live', transcription: 'tools' } as const

export type VoiceTab = keyof typeof areaByTab

const botName = (bot: AgentConversation) => bot.title || t('Bot|deviceApps')

function stateOf(
  area: Area,
  view: View<Area> | undefined,
  speech: ReturnType<typeof parseSpeechVoices> | undefined,
  transcription: string | undefined,
) {
  if (!view) return t('Unavailable')
  if (area === 'tools') {
    const value = view.value as Values['tools']

    return value.transcription ? (transcription ?? t('On')) : t('Off|audioTools')
  }
  const { enabled, choice } = view.value as Values['readAloud' | 'live']

  if (!enabled) return t('Off|audioTools')
  if (!choice) return t('Use my usual voice')
  if (choice.provider === 'device') return choice.voice ?? t('This computer’s voice')

  return voiceLabel(
    choice.voice,
    area === 'readAloud' ? speech?.[choice.provider]?.labels : undefined,
  )
}

function VoiceBotIcon({ bot, size }: { bot: AgentConversation; size: number }) {
  if (!bot.avatar) return <Avatar name={botName(bot)} size={size} />

  return (
    <AgentAvatar
      agentId={bot.sessionId}
      avatar={bot.avatar}
      avatarBackground={bot.avatarBackground}
      size={size}
      showBadge={false}
      still
    />
  )
}

function ScopeButton({
  active,
  icon,
  label,
  description,
  choose,
}: {
  active: boolean
  icon: ReactNode
  label: string
  description: string
  choose: () => void
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      onClick={choose}
      aria-pressed={active}
      className={clsx(
        'h-auto min-h-14 min-w-16 flex-1 flex-col justify-center gap-0.5 rounded-xl px-2 py-1.5 text-start @[668px]:min-h-16 @[668px]:w-full @[668px]:flex-row @[668px]:justify-start @[668px]:gap-2 @[668px]:px-2.5',
        active && 'bg-state-selected',
      )}
    >
      <span aria-hidden className="grid size-9 shrink-0 place-items-center @[800px]:size-11">
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words whitespace-normal text-[14px] font-bold text-primary">
          {label}
        </span>
        <span className="sr-only font-normal text-secondary @[668px]:not-sr-only @[668px]:block @[668px]:truncate">
          {description}
        </span>
      </span>
      {active && <Check aria-hidden className="hidden size-4 shrink-0 text-link @[668px]:block" />}
    </Button>
  )
}

export function BotVoiceWorkspace({
  current,
  panelClass,
  reading,
  live,
  transcription,
  ...props
}: Omit<ScopeProps, 'selected' | 'botIds' | 'botLabels' | 'portrait'> & {
  current: VoiceTab | 'audio'
  panelClass: string
  reading: ReactNode
  live: ReactNode
  transcription: (permissions: ReactNode) => ReactNode
}) {
  const { data, isError, refetch } = useVoiceBots(props.teamId)
  const [selectedId, select] = useState<string>()
  const [page, setPage] = useState(0)
  const all = data?.filter((bot) => ownsVoiceBot(props.userId, bot)) ?? []
  const pages = Math.max(1, Math.ceil(all.length / props.offer.maxBots))
  const currentPage = Math.min(page, pages - 1)
  const bots = all.slice(currentPage * props.offer.maxBots, (currentPage + 1) * props.offer.maxBots)
  const botIds = bots.map((bot) => bot.sessionId)
  const selected = bots.find((bot) => bot.sessionId === selectedId)
  const portraits = selected ? [selected] : bots.slice(0, 3)
  const scope = {
    ...props,
    botIds,
    botLabels: Object.fromEntries(bots.map((bot) => [bot.sessionId, botName(bot)])),
    selected,
    portrait: (
      <div
        aria-hidden
        className="isolate flex shrink-0 items-center justify-center -space-x-5 rtl:space-x-reverse"
      >
        {portraits.map((bot) => (
          <VoiceBotIcon key={bot.sessionId} bot={bot} size={selected ? 78 : 51} />
        ))}
      </div>
    ),
  }
  const area = current === 'audio' ? 'tools' : areaByTab[current]
  const speech = useQuery(
    {
      queryKey: [...voiceKey(props.userId), 'speech-voices'],
      queryFn: () => window.api.mexericaSpeechVoices(),
      enabled:
        area === 'readAloud' &&
        Boolean(
          props.keys?.some(
            ({ provider, status }) =>
              status === 'ok' && props.voice.tts.some((entry) => entry === provider),
          ),
        ),
    },
    queryClient,
  )
  const transcriptionOffer = useTranscriptionCapabilities(props.userId)
  const transcriptionPreference = useTranscriptionPreference(
    props.userId,
    current === 'transcription' && Boolean(transcriptionOffer?.choice),
  )
  const transcriber =
    transcriptionPreference.data?.preference.provider === 'deepgram'
      ? 'Deepgram'
      : transcriptionOffer
        ? 'Mamute'
        : undefined
  const list = useBotAreaList(
    props.userId,
    props.teamId,
    area,
    botIds,
    current !== 'audio' && (area !== 'tools' || Boolean(props.offer.tools)),
  )
  const move = (next: number) => {
    select(undefined)
    setPage(next)
  }

  return (
    <div hidden={current === 'audio'} className="mt-5 min-w-0 @container @[800px]:mt-6">
      <div className="grid min-w-0 gap-4 @[668px]:grid-cols-[180px_minmax(0,1fr)] @[668px]:gap-[18px] @[800px]:grid-cols-[224px_minmax(0,1fr)] @[800px]:gap-[30px]">
        <aside
          aria-label={t('Your Bots')}
          className="min-w-0 @[668px]:border-e @[668px]:border-line-control @[668px]:pe-2.5 @[800px]:pe-5"
        >
          <h2 className="hidden px-2 pb-3 text-[15px] font-semibold text-primary @[668px]:block">
            {t('Your Bots')}
          </h2>
          {isError ? (
            <Button size="sm" variant="ghost" onClick={() => void refetch()}>
              {t('Try again')}
            </Button>
          ) : (
            !data && (
              <p role="status" className="px-2 py-1 text-[12px] text-secondary">
                {t('Loading…')}
              </p>
            )
          )}
          <div className="scrollbar-thin flex gap-1 overflow-auto @[668px]:max-h-[36rem] @[668px]:flex-col">
            {botIds.length > 0 && (
              <ScopeButton
                active={!scope.selected}
                choose={() => select(undefined)}
                icon={<Users aria-hidden className="size-6 text-link" />}
                label={t('All|audioBots')}
                description={t('{count} Bots', { count: botIds.length })}
              />
            )}
            {data && !botIds.length && (
              <p className="px-2 py-1 text-[12px] text-secondary">
                {t('No Bots to configure in this team.')}
              </p>
            )}
            {bots.map((bot) => (
              <ScopeButton
                key={bot.sessionId}
                active={scope.selected?.sessionId === bot.sessionId}
                choose={() => select(bot.sessionId)}
                icon={<VoiceBotIcon bot={bot} size={44} />}
                label={botName(bot)}
                description={stateOf(area, list.data?.get(bot.sessionId), speech.data, transcriber)}
              />
            ))}
          </div>
          {botIds.length > 0 && (
            <p className="hidden px-2 pt-4 text-[13px] leading-[1.45] text-secondary @[668px]:block">
              {current === 'reading'
                ? t(
                    'Use All to set a shared voice or pick a Bot to make it your own. Dictation applies to every conversation.',
                  )
                : t('Each Bot has its own settings. Pick another Bot to set it up.')}
            </p>
          )}
          {pages > 1 && (
            <div className="flex items-center justify-between gap-1">
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('Previous page')}
                disabled={currentPage === 0}
                onClick={() => move(currentPage - 1)}
              >
                <ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />
              </Button>
              <span className="text-[12px] text-secondary">
                {currentPage + 1} / {pages}
              </span>
              <Button
                size="xs"
                variant="ghost"
                aria-label={t('Next page')}
                disabled={currentPage >= pages - 1}
                onClick={() => move(currentPage + 1)}
              >
                <ChevronRight aria-hidden className="size-4 rtl:rotate-180" />
              </Button>
            </div>
          )}
        </aside>
        <div className="min-w-0">
          <Tabs.Panel value="reading" className={panelClass} keepMounted>
            {botIds.length > 0 && (
              <ReadScope key={currentPage} {...scope} active={current === 'reading'} />
            )}
            {reading}
          </Tabs.Panel>
          <Tabs.Panel value="live" className={panelClass} keepMounted>
            {botIds.length > 0 && (
              <LiveScope key={currentPage} {...scope} active={current === 'live'} />
            )}
            {live}
          </Tabs.Panel>
          <Tabs.Panel value="transcription" className={panelClass} keepMounted>
            {botIds.length > 0 && (
              <ToolScope
                key={currentPage}
                {...scope}
                active={current === 'transcription'}
                settings={transcription}
              />
            )}
            {botIds.length === 0 && transcription(null)}
          </Tabs.Panel>
        </div>
      </div>
    </div>
  )
}
