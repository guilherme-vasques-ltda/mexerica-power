import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, MessageCircle } from 'lucide-react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { useBypassControl } from '../../components/agent/panel/sessionBypass'
import { BotAccessSection } from '../../components/channels/BotAccessSection'
import { openBotChannel, ownsBot } from '../../components/channels/botChannel'
import { BotDetailsCard } from '../../components/channels/BotDetailsCard'
import { useBotCredentials } from '../../components/channels/useBotCredentials'
import { useBotRuntimeControl } from '../../components/channels/useBotRuntimeControl'
import { useAgentSessions } from '../../components/sidebar/agentSessions'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { participantsQuery } from '../../lib/query/team'
import { LoadFailed } from '../../views/settings/shared'
import { leaveSettings } from '../settings-link/leaveGuard'

import { BotEditor } from './BotEditor'
import { BotSkills } from './BotSkills'
import { BotSettingsSections } from './BotSettingsSections'
import { SectionFold } from './section-fold'

import type { UserInfo } from '../../types'
import type { BotTab } from './route'

/** One Bot's page inside Settings: its editor for its owner, and only what may be read for anyone else. */
export function BotSettingsDetail({
  teamId,
  bot,
  user,
  tab,
  backLabel = t('Bot settings'),
  onBack,
  onOpenConversation,
}: {
  teamId: string
  bot: string
  user: UserInfo
  /** The editor tab to start on. */
  tab?: BotTab
  /** Where Back goes: the list, or what was open before Settings. */
  backLabel?: string
  onBack: () => void
  onOpenConversation: ((sessionId: string) => void) | undefined
}) {
  const sessions = useAgentSessions(teamId)
  const rows = sessions.data
  const listed = rows?.find((row) => row.sessionId === bot)
  const owned = ownsBot(teamId, bot, user.id, null)
  const refresh = () =>
    void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(teamId) })
  const runtime = useBotRuntimeControl(teamId, bot, owned, user, refresh)
  const credentials = useBotCredentials(teamId, owned ? bot : undefined)
  const bypassControl = useBypassControl(bot)
  const title = listed?.title || t('Bot|deviceApps')
  const direct =
    owned &&
    listed?.agentRuntime === 'mexerica-engine' &&
    !listed.archivedAt &&
    !listed.parentSessionId &&
    !listed.readOnly &&
    !listed.activitySource?.linkedSlackThread
  const { data: access } = useQuery({
    ...participantsQuery(teamId, bot),
    enabled: direct && Boolean(onOpenConversation),
  })
  const privateChat =
    direct &&
    access?.generalAccess === 'none' &&
    access.participants.every((person) => person.id === user.id)

  const openChat =
    onOpenConversation &&
    (() =>
      openBotChannel(teamId, bot, (key) => onOpenConversation(key.replace(/^agent-session:/, ''))))

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={() => leaveSettings(onBack)}>
          <ChevronLeft aria-hidden className="size-3.5 rtl:rotate-180" />
          {backLabel}
        </Button>
        {onOpenConversation && openChat && (
          <div className="flex flex-wrap justify-end gap-2">
            {privateChat && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => leaveSettings(() => onOpenConversation(bot))}
              >
                {t('Open private chat')}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => leaveSettings(openChat)}>
              <MessageCircle aria-hidden className="size-3.5" />
              {t('Open chat')}
            </Button>
          </div>
        )}
      </div>
      {sessions.isError && (
        <LoadFailed
          message={t('Could not load conversations')}
          onRetry={() => void sessions.refetch()}
        />
      )}
      {sessions.isError && !rows ? null : rows && !listed ? (
        <p className="text-[13px] text-secondary">
          {t('This Bot is no longer available in this team.')}
        </p>
      ) : owned && listed ? (
        <>
          <div className="flex items-center gap-3">
            <AgentAvatar
              agentId={bot}
              avatar={listed.avatar}
              avatarBackground={listed.avatarBackground}
              provider={listed.agentRuntime}
              runtimeId={listed.runtimeId}
              size={40}
            />
            <div className="min-w-0">
              <h1 className="truncate text-[18px] font-semibold text-main">{title}</h1>
              <p className="text-[12.5px] text-tertiary">
                {t('Only you can edit this Bot. Saving updates its next turn.')}
              </p>
            </div>
          </div>
          <BotEditor
            teamId={teamId}
            bot={bot}
            title={title}
            instructions={listed.instructions ?? ''}
            rows={sessions.isError ? undefined : rows}
            runtimeId={runtime?.value?.id ?? listed.runtimeId}
            initialTab={tab}
            sections={(place, openTab) => (
              <>
                {place === 'skills' && (
                  <BotSkills
                    teamId={teamId}
                    bot={bot}
                    builtIn={
                      (runtime?.value?.provider ?? listed.agentRuntime) === 'mexerica-engine'
                    }
                  />
                )}
                {place === 'connections' && (
                  <SectionFold value="open">
                    <BotAccessSection
                      credentials={credentials}
                      bypassControl={bypassControl}
                      owned
                      teamId={teamId}
                      botId={bot}
                    />
                  </SectionFold>
                )}
                <BotSettingsSections
                  teamId={teamId}
                  bot={bot}
                  owned
                  readable
                  runtime={runtime}
                  listed={listed}
                  tab={place}
                  onShowChat={openChat && (() => leaveSettings(openChat))}
                  onOpenAutomations={() => openTab('automations')}
                />
              </>
            )}
          />
        </>
      ) : (
        <>
          <BotDetailsCard
            teamId={teamId}
            bot={bot}
            title={title}
            agent={{ avatar: listed?.avatar, provider: listed?.agentRuntime }}
            loading={!listed}
            owned={false}
            canOpenDesktop={false}
          />
          {listed && (
            <>
              <p className="text-[13px] text-secondary">{t('Only the owner can edit this Bot.')}</p>
              <BotSettingsSections
                teamId={teamId}
                bot={bot}
                owned={false}
                readable={false}
                runtime={undefined}
                listed={listed}
              />
            </>
          )}
        </>
      )}
    </div>
  )
}
