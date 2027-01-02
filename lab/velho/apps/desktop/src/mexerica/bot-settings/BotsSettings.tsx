import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Monitor } from 'lucide-react'
import { useState } from 'react'

import { AgentAvatar } from '../../components/agent/AgentAvatar'
import { threadRuntimeName } from '../../components/agent/panel/threadBadges'
import { agentSessionsQuery } from '../../components/sidebar/agentSessions'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { queryClient } from '../../lib/query/client'
import { LoadFailed } from '../../views/settings/shared'
import { ReservedArchived } from '../reserved-bots/ReservedArchived'
import { BotVoiceBadge } from '../voice/BotVoiceBadge'
import { useBotVoices } from '../voice/use-bot-voice'
import { useVoiceCapabilities } from '../voice/use-voice'

import { BotDirectory } from './BotDirectory'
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
  const [filter, setFilter] = useState('')
  const sessions = useQuery(agentSessionsQuery(teamId), queryClient)
  const rows = sessions.isError ? undefined : sessions.data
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

  const term = filter.trim().toLocaleLowerCase()
  const visible = term ? bots.filter((bot) => bot.title?.toLocaleLowerCase().includes(term)) : bots

  return (
    <BotDirectory teamId={teamId} userId={user?.id ?? ''} onOpenConversation={onOpenConversation}>
      {(bots.length > 6 || filter) && (
        <input
          type="search"
          aria-label={t('Search Bots')}
          placeholder={t('Search Bots')}
          value={filter}
          className="my-2 w-full rounded-lg border border-line-control bg-surface-sheet px-3 py-2 text-[13px] text-main focus:border-line-focus"
          onChange={(event) => setFilter(event.target.value)}
        />
      )}
      {rows && term && !visible.length && (
        <p className="text-[13px] text-secondary">{t('No results')}</p>
      )}
      {sessions.isError && (
        <LoadFailed
          message={t('Could not load conversations')}
          onRetry={() => void sessions.refetch()}
        />
      )}
      {sessions.isPending && <p className="text-[13px] text-tertiary">{t('Loading…')}</p>}
      {rows && bots.length === 0 && <p className="text-[13px] text-tertiary">{t('No Bots yet')}</p>}
      <ul className="divide-y divide-line-control">
        {visible.map((bot) => {
          const title = bot.title || t('Bot|deviceApps')
          const where = threadRuntimeName(bot.agentRuntime, bot.runtimeLabel)

          return (
            <li key={bot.sessionId}>
              <button
                type="button"
                aria-label={t('Settings of {name}', { name: title })}
                onClick={() => setSelected(bot.sessionId)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-4 text-start outline-none hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
              >
                <AgentAvatar
                  agentId={bot.sessionId}
                  avatar={bot.avatar}
                  avatarBackground={bot.avatarBackground}
                  provider={bot.agentRuntime}
                  runtimeId={bot.runtimeId}
                  size={52}
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-[14px] font-semibold text-main">{title}</span>
                  {bot.instructions?.trim() && (
                    <span
                      dir="auto"
                      className="mt-0.5 line-clamp-2 break-words text-[13px] text-secondary"
                    >
                      {bot.instructions.trim()}
                    </span>
                  )}
                  <span className="mt-1 flex items-center gap-1.5 text-[12px] text-tertiary">
                    <Monitor aria-hidden className="size-3.5 shrink-0" />
                    <span className="truncate">{where ?? t('No computer chosen yet')}</span>
                  </span>
                </span>
                {voices?.[bot.sessionId] && <BotVoiceBadge badge={voices[bot.sessionId].badge} />}
                <ChevronRight
                  aria-hidden
                  className="size-4 shrink-0 text-tertiary rtl:rotate-180"
                />
              </button>
            </li>
          )
        })}
      </ul>
      <ReservedArchived teamId={teamId} />
    </BotDirectory>
  )
}
