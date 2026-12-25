import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { ConnectionLogo } from '../composio/ConnectionLogo'
import { LogoFrame } from '../connector-accounts/LogoFrame'

import { providerName } from './contract'
import { packageText } from './texts'
import { usePackageConnections } from './use-bot-packages'

import type { PackageRequirement, RequirementState } from './contract'

type Row = PackageRequirement & { state?: RequirementState }

/** With no `state` the Bot does not exist yet, so only the person's own connection is known. */
function stateOf(row: Row, connected: boolean) {
  if (row.state === 'ready') return { text: packageText.ready(), tone: 'running' as const }
  if (row.state === 'unknown') return { text: packageText.unread(), tone: 'warning' as const }
  if (row.state === 'missing' && connected)
    return { text: packageText.notAllowed(), tone: 'warning' as const }

  return connected
    ? { text: packageText.connected(), tone: 'running' as const }
    : { text: packageText.notConnected() }
}

/** The connections a package uses, the required ones apart, each with its state and a way to connect. */
export function Requirements({ teamId, rows }: { teamId: string; rows: Row[] }) {
  const { connected, connect, busy } = usePackageConnections(teamId)
  const groups = [
    { title: packageText.required(), rows: rows.filter((row) => row.required) },
    { title: packageText.recommended(), rows: rows.filter((row) => !row.required) },
  ].filter((group) => group.rows.length > 0)

  return (
    <div className="space-y-3">
      {groups.map((group) => (
        <section key={group.title} aria-label={group.title} className="space-y-2">
          <h4 className="text-xs font-medium text-tertiary">{group.title}</h4>
          <ul className="space-y-2">
            {group.rows.map((row) => {
              const has = connected(row.provider)
              const start = has || row.state === 'ready' ? undefined : connect(row.provider)
              const name = providerName(row.provider)
              const state = stateOf(row, has)

              return (
                <li key={row.provider} className="flex items-start gap-3">
                  <LogoFrame size={28}>
                    {(inner) => (
                      <ConnectionLogo
                        teamId={teamId}
                        toolkit={row.provider}
                        name={name}
                        size={inner}
                      />
                    )}
                  </LogoFrame>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-medium text-primary">{name}</p>
                    <p dir="auto" className="text-xs text-secondary">
                      {row.reason}
                    </p>
                    <p className="flex items-center gap-1.5 text-xs text-tertiary">
                      {state.tone && <StatusDot tone={state.tone} label={state.text} />}
                      {state.text}
                    </p>
                  </div>
                  {start && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={start}>
                      {packageText.connect(name)}
                    </Button>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </div>
  )
}
