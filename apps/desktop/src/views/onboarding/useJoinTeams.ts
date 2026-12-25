import { useState } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useResetOnKey } from '../useResetOnKey'

import type { DiscoverableTeam, TeamInvitation } from '../../types'

const toggled = (ids: ReadonlySet<string>, id: string) => {
  const next = new Set(ids)

  if (!next.delete(id)) next.add(id)

  return next
}

/**
 * Picking teams joins nothing: `join` takes the whole selection, one team at a time. A team that
 * fails stays selected for another try, and `onJoined` waits until every selected one is in.
 */
export function useJoinTeams({
  pending,
  teams,
  onAcceptInvitation,
  onJoinTeam,
  onJoined,
}: {
  pending: TeamInvitation[]
  teams: DiscoverableTeam[]
  onAcceptInvitation: (invitationId: string) => Promise<string>
  onJoinTeam: (teamId: string) => Promise<void>
  onJoined: (teamId: string) => void
}) {
  // Accepting drops an invitation from `pending`, but its card stays here as "Joined".
  const [invitations, setInvitations] = useState(pending)
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [joined, setJoined] = useState<string[]>([])
  const [acting, setActing] = useState<string | null>(null)

  useResetOnKey(pending.map(({ id }) => id).join(','), () => {
    setInvitations((shown) => [
      ...shown,
      ...pending.filter(({ id }) => !shown.some((invitation) => invitation.id === id)),
    ])
  })

  const join = async () => {
    const done = [...joined]
    let failed = false
    const attempt = async (id: string, title: string, enter: () => Promise<string>) => {
      setActing(id)
      try {
        done.push(await enter())
        setJoined([...done])
        setSelected((ids) => toggled(ids, id))
      } catch (error) {
        failed = true
        toast.apiError(title, error, { fallback: t('Check your connection and try again.') })
      }
    }

    for (const { id, teamId } of invitations)
      if (selected.has(id) && !done.includes(teamId))
        await attempt(id, t('Could not accept invitation'), () => onAcceptInvitation(id))
    for (const { id, name } of teams)
      if (selected.has(id) && !done.includes(id))
        await attempt(id, t('Could not join {name}', { name }), async () => {
          await onJoinTeam(id)

          return id
        })
    setActing(null)
    if (!failed && done[0]) onJoined(done[0])
  }

  return {
    invitations,
    selected,
    joined,
    acting,
    toggle: (id: string) => setSelected((ids) => toggled(ids, id)),
    join,
  }
}
