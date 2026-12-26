// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { InvitationList } from '../../components/InvitationList'
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { useJoinTeams } from './useJoinTeams'

import type { DiscoverableTeam, TeamInvitation, UserInfo } from '../../types'

/** The first name, or what comes before the @ when the name is an e-mail address. */
function firstNameOf(user: UserInfo): string {
  const first = (user.name || user.username || '').trim().split(/\s+/)[0] ?? ''

  return first.includes('@') ? first.slice(0, first.indexOf('@')) : first
}

/** The teams already waiting for a new account, before it gets one of its own. */
export function JoinTeamsStep({
  user,
  pendingInvitations,
  teams,
  onAcceptInvitation,
  onJoinTeam,
  onJoined,
  onCreateOwn,
}: {
  user: UserInfo
  pendingInvitations: TeamInvitation[]
  teams: DiscoverableTeam[]
  onAcceptInvitation: (invitationId: string) => Promise<string>
  onJoinTeam: (teamId: string) => Promise<void>
  onJoined: (teamId: string) => void
  onCreateOwn: () => void
}) {
  const { invitations, discoverable, selected, joined, acting, toggle, join } = useJoinTeams({
    pending: pendingInvitations,
    teams,
    onAcceptInvitation,
    onJoinTeam,
    onJoined,
  })
  const joining = acting !== null

  return (
    <div className="mx-auto flex w-full max-w-[520px] flex-col gap-5">
      <div className="space-y-1">
        <h1 className="text-[22px] font-semibold leading-tight text-primary">{t('Join a team')}</h1>
        <p className="text-[13px] leading-relaxed text-secondary">
          {t(
            'Hi {name}! You have {teams} waiting for you — join the ones you want, or create your own team.',
            { name: firstNameOf(user) || t('there'), teams: t('teams') },
          )}
        </p>
      </div>
      <div className="max-h-[52vh] space-y-2 overflow-y-auto scrollbar-thin">
        <InvitationList
          invitations={invitations}
          discoverableTeams={discoverable}
          joinedTeamIds={new Set(joined)}
          actingInvitationId={acting}
          joiningTeamId={acting}
          selection={{
            invitationIds: selected,
            teamIds: selected,
            committing: joining,
            onToggleInvitation: ({ id }) => toggle(id),
            onToggleTeam: ({ id }) => toggle(id),
          }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          variant="ghost"
          disabled={joining || joined.length > 0}
          onClick={onCreateOwn}
          className="titlebar-no-drag"
        >
          {t('Create a new team instead')}
        </Button>
        <Button
          disabled={joining || (selected.size === 0 && joined.length === 0)}
          onClick={() => void join()}
          className="titlebar-no-drag"
        >
          {joining ? t('Joining…') : t('Continue')}
        </Button>
      </div>
    </div>
  )
}
