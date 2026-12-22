import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, MessageCircle } from 'lucide-react'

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

import { BotSettingsSections } from './BotSettingsSections'

import type { UserInfo } from '../../types'

/** One Bot's settings inside Settings: what its chat's details show, with a way back to the list. */
export function BotSettingsDetail({
  teamId,
  bot,
  user,
  onBack,
  onOpenConversation,
}: {
  teamId: string
  bot: string
  user: UserInfo
  onBack: () => void
  onOpenConversation: ((sessionId: string) => void) | undefined
}) {
  const listed = useAgentSessions(teamId).data?.find((row) => row.sessionId === bot)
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

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ChevronLeft aria-hidden className="size-3.5" />
          {t('Bot settings')}
        </Button>
        {onOpenConversation && (
          <div className="flex flex-wrap justify-end gap-2">
            {privateChat && (
              <Button size="sm" variant="secondary" onClick={() => onOpenConversation(bot)}>
                {t('Open private chat')}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                openBotChannel(teamId, bot, (key) =>
                  onOpenConversation(key.replace(/^agent-session:/, '')),
                )
              }
            >
              <MessageCircle aria-hidden className="size-3.5" />
              {t('Open chat')}
            </Button>
          </div>
        )}
      </div>
      <BotDetailsCard
        teamId={teamId}
        bot={bot}
        title={title}
        agent={{ avatar: listed?.avatar, provider: listed?.agentRuntime }}
        loading={!listed}
        owned={owned}
        canOpenDesktop={false}
        onEdited={refresh}
        runtime={runtime}
      />
      <BotAccessSection
        credentials={credentials}
        bypassControl={bypassControl}
        owned={owned}
        teamId={teamId}
        botId={bot}
      />
      <BotSettingsSections
        teamId={teamId}
        bot={bot}
        owned={owned}
        readable
        runtime={runtime}
        listed={listed}
      />
    </div>
  )
}
