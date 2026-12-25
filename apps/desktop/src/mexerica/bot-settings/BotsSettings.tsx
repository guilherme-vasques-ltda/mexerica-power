import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { threadRuntimeName } from '../../components/agent/panel/threadBadges'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { SectionHeader } from '../../views/settings/shared'
import { ReservedArchived } from '../reserved-bots/ReservedArchived'
import { BotVoiceBadge } from '../voice/BotVoiceBadge'
import { useBotVoices } from '../voice/use-bot-voice'
import { useVoiceCapabilities } from '../voice/use-voice'

import { BotSettingsDetail } from './BotSettingsDetail'

import type { BotEditorRoute } from './route'

/** Settings → Bots: each Bot with its face, opening its settings right here. */
export function BotsSettings({
  teamId,
  opened,
  onLeave,
  onOpenConversation,
}: {
  teamId: string
  /** The Bot Settings was opened on, from its chat or a link: Back returns there, not to the list. */
  opened?: BotEditorRoute
  onLeave?: () => void
  onOpenConversation: ((sessionId: string) => void) | undefined
}) {
  const user = useCurrentUser()
  const [selected, setSelected] = useState<string | null>(opened?.bot ?? null)
  const rows = useQuery(agentSessionsQuery(teamId), queryClient).data
  const bots = (rows ?? []).filter(
    (row) => isBotRow(row) && row.isOwner !== false && !row.group && row.kind !== 'channel',
  )
  const voice = useVoiceCapabilities(user?.id ?? '')
  const voices = useBotVoices(
    user?.id ?? '',
    teamId,
    bots.slice(0, 50).map((bot) => bot.sessionId),
    Boolean(voice?.botVoice),
  )

  if (selected && user)
    return (
      <BotSettingsDetail
        key={selected}
        teamId={teamId}
        bot={selected}
        user={user}
        {...(opened && onLeave
          ? { tab: opened.tab, backLabel: t('Back'), onBack: onLeave }
          : { onBack: () => setSelected(null) })}
        onOpenConversation={onOpenConversation}
      />
    )

  return (
    <div>
      <SectionHeader
        title={t('Bot settings')}
        description={t(
          'Pick a Bot to change its name, instructions, memory, connections and tools.',
        )}
      />
      {!rows && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {rows && bots.length === 0 && <p className="text-[13px] text-tertiary">{t('No Bots yet')}</p>}
      <ul className="divide-y divide-line-control">
        {bots.map((bot) => {
          const title = bot.title || t('Bot|deviceApps')
          const where = threadRuntimeName(bot.agentRuntime, bot.runtimeLabel)

          return (
            <li key={bot.sessionId}>
              <button
                type="button"
                aria-label={t('Settings of {name}', { name: title })}
                onClick={() => setSelected(bot.sessionId)}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                <AgentAvatar
                  agentId={bot.sessionId}
                  avatar={bot.avatar}
                  avatarBackground={bot.avatarBackground}
                  provider={bot.agentRuntime}
                  runtimeId={bot.runtimeId}
                  size={32}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[13px] font-medium text-main">{title}</span>
                  <span className="truncate text-[12px] text-tertiary">
                    {where ?? t('No computer chosen yet')}
                  </span>
                </span>
                {voices?.[bot.sessionId] && <BotVoiceBadge badge={voices[bot.sessionId].badge} />}
                <ChevronRight aria-hidden className="size-4 shrink-0 text-tertiary" />
              </button>
            </li>
          )
        })}
      </ul>
      <ReservedArchived teamId={teamId} />
    </div>
  )
}
