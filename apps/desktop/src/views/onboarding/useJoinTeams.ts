// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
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
  const [accepted, setAccepted] = useState<TeamInvitation[]>([])
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set())
  const [joined, setJoined] = useState<string[]>([])
  const [acting, setActing] = useState<string | null>(null)

  // An invitation takes precedence over discovery. The first matching invite
  // wins if an older server has duplicates.
  const invited = new Map<string, TeamInvitation>()

  for (const item of [...accepted, ...pending])
    if (!invited.has(item.teamId)) invited.set(item.teamId, item)
  const invitations = [...invited.values()]
  const discoverable = teams.filter(({ id }) => !invited.has(id))
  const choices = [...invitations, ...discoverable].map(({ id }) => id)

  // A withdrawn invite never turns silently into a domain join (possibly
  // with a different role), or vice versa.
  useResetOnKey(choices.join(','), () => {
    const available = new Set(choices)

    setSelected((current) => new Set([...current].filter((id) => available.has(id))))
  })

  const join = async () => {
    const done = [...joined]
    let failed = false
    const attempt = async (id: string, title: string, enter: () => Promise<string>) => {
      setActing(id)
      try {
        done.push(await enter())
        setJoined([...done])
        setSelected((ids) => new Set([...ids].filter((item) => item !== id)))
      } catch (error) {
        failed = true
        toast.apiError(title, error, { fallback: t('Check your connection and try again.') })
      }
    }

    for (const invitation of invitations) {
      const { id, teamId } = invitation

      if (selected.has(id) && !done.includes(teamId))
        await attempt(id, t('Could not accept invitation'), async () => {
          const acceptedId = await onAcceptInvitation(id)

          setAccepted((items) => [...items, invitation])

          return acceptedId
        })
    }
    for (const { id, name } of discoverable)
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
    discoverable,
    selected,
    joined,
    acting,
    toggle: (id: string) => setSelected((ids) => toggled(ids, id)),
    join,
  }
}
