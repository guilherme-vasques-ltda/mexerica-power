import { Block, Loaded, Stat, StatGrid } from './parts'
import { adminText } from './text'
import { useAdminOverview, useAdminSummary } from './use-admin'
import { XBotBlock } from './XBotBlock'

const ratio = (part: number, whole: number) =>
  whole > 0 ? `${String(Math.round((part / whole) * 100))}%` : '—'

/** Active people, sign-ups, teams and Bots: counts only. */
export function OverviewTab() {
  const summary = useAdminSummary()
  const overview = useAdminOverview()

  return (
    <>
      <Block title={adminText('activePeople')} hint={adminText('activeHint')}>
        <Loaded query={summary}>
          {({ people }) => (
            <StatGrid>
              <Stat label={adminText('day')} value={people.day} />
              <Stat label={adminText('week')} value={people.week} />
              <Stat label={adminText('month')} value={people.month} />
              <Stat label={adminText('stickiness')} value={ratio(people.day, people.month)} />
            </StatGrid>
          )}
        </Loaded>
      </Block>
      <Block title={adminText('signups')}>
        <Loaded query={overview}>
          {({ users, firstAgentUsers }) => (
            <StatGrid>
              <Stat label={adminText('total')} value={users.total} />
              <Stat label={adminText('newToday')} value={users.today} />
              <Stat label={adminText('new7d')} value={users.last7d} />
              <Stat
                label={adminText('new30d')}
                value={users.last30d}
                hint={`${adminText('activation')}: ${String(firstAgentUsers.last30d)}`}
              />
            </StatGrid>
          )}
        </Loaded>
      </Block>
      <Block title={adminText('teams')}>
        <Loaded query={overview}>
          {({ workspaces, activeWorkspaces }) => (
            <StatGrid>
              <Stat label={adminText('total')} value={workspaces.total} />
              <Stat label={adminText('activeTeams24h')} value={activeWorkspaces.last24h} />
              <Stat label={adminText('activeTeams7d')} value={activeWorkspaces.last7d} />
              <Stat label={adminText('activeTeams30d')} value={activeWorkspaces.last30d} />
            </StatGrid>
          )}
        </Loaded>
      </Block>
      <Block title={adminText('bots')}>
        <Loaded query={summary}>
          {({ bots }) => (
            <StatGrid>
              <Stat
                label={adminText('botsTotal')}
                value={bots.total}
                hint={`${adminText('botsPublic')}: ${String(bots.public)}`}
              />
              <Stat label={adminText('botsActive7d')} value={bots.active7d} />
              <Stat label={adminText('botsActive30d')} value={bots.active30d} />
              <Stat label={adminText('botsCreated30d')} value={bots.created30d} />
            </StatGrid>
          )}
        </Loaded>
      </Block>
      <XBotBlock />
    </>
  )
}
