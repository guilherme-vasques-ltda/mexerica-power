import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'
import { Users } from 'lucide-react'

import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { participantsQuery } from '../../lib/query/team'

import { channelAccess } from './channel'

/** The people of a channel, read again whenever someone came in or left. */
function useChannelPeople(teamId: string, channelId: string, revision: number) {
  const query = participantsQuery(teamId, channelId)

  useEffect(() => {
    if (revision > 0)
      void queryClient.invalidateQueries({ queryKey: participantsQuery(teamId, channelId).queryKey })
  }, [teamId, channelId, revision])

  return useQuery(query, queryClient).data
}

type Channel = { teamId: string; channelId: string; revision: number }

/** Under a channel's name: who in the team sees it. */
export function ChannelAccessLine(channel: Channel) {
  const access = useChannelPeople(channel.teamId, channel.channelId, channel.revision)

  if (!access || access.shareable === false) return null

  return (
    <span className="truncate text-[12px] font-normal leading-4 text-secondary">
      {channelAccess(access.generalAccess).title}
    </span>
  )
}

/** How many are in the channel; it opens and closes who they are. */
export function ChannelMembersButton({
  agents,
  open,
  onToggle,
  ...channel
}: Channel & { agents: number; open: boolean; onToggle: () => void }) {
  const access = useChannelPeople(channel.teamId, channel.channelId, channel.revision)

  if (!access || access.shareable === false) return null
  const count = access.participants.length + agents

  return (
    <Tooltip side="bottom" content={t('Who is in the channel')}>
      <button
        type="button"
        data-summary-toggle
        aria-expanded={open}
        aria-label={t('Who is in the channel: {count}', { count })}
        onClick={onToggle}
        className="titlebar-no-drag flex h-7 shrink-0 items-center gap-1.5 rounded-lg px-2 text-[13px] font-medium tabular-nums text-secondary outline-none transition-colors hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus aria-expanded:bg-state-selected aria-expanded:text-main motion-reduce:transition-none"
      >
        <Users aria-hidden className="size-4" />
        {count}
      </button>
    </Tooltip>
  )
}
