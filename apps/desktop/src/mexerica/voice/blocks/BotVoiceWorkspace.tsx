import { Tabs } from '@base-ui/react/tabs'
import clsx from 'clsx'
import { Check, ChevronLeft, ChevronRight, Users } from 'lucide-react'
import { useState } from 'react'

import { ChatIcon } from '../../../components/channels/channelParts'
import { Button } from '../../../components/ui/button'
import { t } from '../../../i18n'
import { ownsVoiceBot, useVoiceBots } from '../own-voice-bots'
import { VOICE_PROVIDER_INFO } from '../providers'
import { useBotAreaList } from '../use-bot-voice-areas'

import { LiveScope, ReadScope, ToolScope } from './BotVoiceScopes'

import type { AgentConversation } from '../../../api/agent-types'
import type { Area, Values, View } from '../bot-voice-areas'
import type { ScopeProps } from './BotVoiceScopes'
import type { ReactNode } from 'react'

const areaByTab = { reading: 'readAloud', live: 'live', transcription: 'tools' } as const

export type VoiceTab = keyof typeof areaByTab

const botName = (bot: AgentConversation) => bot.title || t('Bot|deviceApps')

function stateOf(area: Area, view: View<Area> | undefined) {
  if (!view) return t('Unavailable')
  if (area === 'tools') {
    const value = view.value as Values['tools']

    return value.transcription || value.translation ? t('On') : t('Off')
  }
  const { enabled, choice } = view.value as Values['readAloud' | 'live']

  if (!enabled) return t('Off')
  if (!choice) return t('Use my usual voice')
  if (choice.provider === 'device') return choice.voice ?? t('This computer’s voice')

  return VOICE_PROVIDER_INFO[choice.provider].name
}

function VoiceBotIcon({ bot }: { bot: AgentConversation }) {
  return (
    <ChatIcon
      faces={[
        {
          id: bot.sessionId,
          name: botName(bot),
          agent: {
            avatar: bot.avatar,
            avatarBackground: bot.avatarBackground,
            provider: bot.agentRuntime,
          },
        },
      ]}
      title={botName(bot)}
      sidebar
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
        'h-auto w-full min-w-0 justify-start gap-2 px-2 py-2 text-start',
        active && 'bg-state-selected',
      )}
    >
      <span className="grid size-8 shrink-0 place-items-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words whitespace-normal text-[13px] font-semibold text-primary">
          {label}
        </span>
        <span className="block truncate text-[12px] font-normal text-secondary">{description}</span>
      </span>
      {active && <Check aria-hidden className="size-4 shrink-0 text-link" />}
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
}: Omit<ScopeProps, 'selected' | 'botIds'> & {
  current: VoiceTab
  panelClass: string
  reading: ReactNode
  live: ReactNode
  transcription: ReactNode
}) {
  const { data, isError, refetch } = useVoiceBots(props.teamId)
  const [selectedId, select] = useState<string>()
  const [page, setPage] = useState(0)
  const all = data?.filter((bot) => ownsVoiceBot(props.userId, bot)) ?? []
  const pages = Math.max(1, Math.ceil(all.length / props.offer.maxBots))
  const currentPage = Math.min(page, pages - 1)
  const bots = all.slice(currentPage * props.offer.maxBots, (currentPage + 1) * props.offer.maxBots)
  const botIds = bots.map((bot) => bot.sessionId)
  const scope = { ...props, botIds, selected: bots.find((bot) => bot.sessionId === selectedId) }
  const area = areaByTab[current]
  const list = useBotAreaList(
    props.userId,
    props.teamId,
    area,
    botIds,
    area !== 'tools' || Boolean(props.offer.tools),
  )
  const move = (next: number) => {
    select(undefined)
    setPage(next)
  }

  return (
    <div className="mt-4 grid min-w-0 items-start gap-4 @container">
      <div className="grid min-w-0 items-start gap-4 @[520px]:grid-cols-[minmax(132px,154px)_minmax(0,1fr)]">
        <aside
          aria-label={t('Your Bots')}
          className="rounded-xl border border-line-control bg-surface-raised p-2"
        >
          <h2 className="px-2 py-1 text-[14px] font-semibold text-primary">{t('Your Bots')}</h2>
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
          {botIds.length > 0 && (
            <ScopeButton
              active={!scope.selected}
              choose={() => select(undefined)}
              icon={<Users aria-hidden className="size-4" />}
              label={t('All|audioBots')}
              description={t('{count} Bots', { count: botIds.length })}
            />
          )}
          {data && !botIds.length && (
            <p className="px-2 py-1 text-[12px] text-secondary">
              {t('No Bots to configure in this team.')}
            </p>
          )}
          <div className="scrollbar-thin max-h-72 overflow-auto">
            {bots.map((bot) => (
              <ScopeButton
                key={bot.sessionId}
                active={scope.selected?.sessionId === bot.sessionId}
                choose={() => select(bot.sessionId)}
                icon={<VoiceBotIcon bot={bot} />}
                label={botName(bot)}
                description={stateOf(area, list.data?.get(bot.sessionId))}
              />
            ))}
          </div>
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
              <ToolScope key={currentPage} {...scope} active={current === 'transcription'} />
            )}
            {transcription}
          </Tabs.Panel>
        </div>
      </div>
    </div>
  )
}
