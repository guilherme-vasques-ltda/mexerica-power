// History entries without what the account may not show: a state, cycle or project of a Linear
// team that is not public never leaves through the team workspace.
import type { LinearSession, ProjectSeen } from './session'

type Owned = ({ team?: { visibility?: string } } & Record<string, unknown>) | null
type Planned = (ProjectSeen & Record<string, unknown>) | null

export type RawHistory = Record<string, unknown> & {
  fromState: Owned
  toState: Owned
  fromCycle: Owned
  toCycle: Owned
  fromProject: Planned
  toProject: Planned
}

export function historyView(session: LinearSession, entry: RawHistory) {
  const owned = (value: Owned) => {
    if (!value || !session.visible(value.team)) return null
    const { team: _, ...rest } = value

    return rest
  }
  const planned = (value: Planned) => {
    if (!value || !session.visibleProject(value)) return null
    const { teams: _, ...rest } = value

    return rest
  }

  return {
    ...entry,
    fromState: owned(entry.fromState),
    toState: owned(entry.toState),
    fromCycle: owned(entry.fromCycle),
    toCycle: owned(entry.toCycle),
    fromProject: planned(entry.fromProject),
    toProject: planned(entry.toProject),
  }
}
