import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'

import { agentPeople } from '../../components/agent/channelPeople'
import { PersonFace } from '../../components/agent/PersonFace'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { participantsQuery } from '../../lib/query/team'
import { personName } from '../removed-person/removedPerson'

import { listNames } from './channel'
import { ChannelMark } from './ChannelMark'

import type { ChannelAgent } from '../../api'

/** A channel with no message yet: its name, who is already here, and a way to bring someone in. */
export function ChannelStart({
  teamId,
  channelId,
  viewerId,
  title,
  agents,
  onAdd,
}: {
  teamId: string
  channelId: string
  viewerId: string
  title: string
  agents: ChannelAgent[]
  onAdd: () => void
}) {
  const people = useQuery(participantsQuery(teamId, channelId), queryClient).data?.participants
  const others = [
    ...(people ?? []).filter((person) => person.id !== viewerId),
    ...agentPeople(agents, viewerId, ''),
  ]
  const names = listNames(others.map((other) => personName(other)))

  return (
    <div className="flex flex-col items-start gap-3 pt-10">
      <ChannelMark size={52} className="-ms-1.5 text-main" />
      <h2 className="max-w-full text-[22px] font-semibold leading-snug text-main [overflow-wrap:anywhere]">
        <bdi>{title}</bdi>
      </h2>
      {people && (
        <>
          <p className="max-w-[520px] text-[14px] leading-relaxed text-secondary">
            {!people.some((person) => person.id === viewerId)
              ? t('This is the start of the channel.')
              : others.length === 0
                ? t('This is the start of the channel. For now, only you are here.')
                : others.length === 1
                  ? t('This is the start of the channel. {name} is already here with you.', {
                      name: names,
                    })
                  : t('This is the start of the channel. {names} are already here with you.', {
                      names,
                    })}
          </p>
          {others.length > 0 ? (
            <div aria-hidden className="flex flex-wrap gap-1.5">
              {others.slice(0, 12).map((other) => (
                <PersonFace key={other.id} person={other} size={36} className="!rounded-full" />
              ))}
            </div>
          ) : (
            <Button variant="secondary" size="sm" onClick={onAdd}>
              <Plus aria-hidden className="size-3.5" />
              {t('Add to channel')}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
