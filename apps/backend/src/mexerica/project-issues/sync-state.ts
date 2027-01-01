// Where an issue should move. It only ever moves forward, and never out of a finished state.
import type { StateSeen } from './sync-store'

export type State = { id: string; type: string; position: number }
export type TeamStates = {
  states: { nodes: State[] }
  gitAutomationStates: {
    nodes: { event: string; state: State | null; targetBranch: { id: string } | null }[]
  }
}
export type Stage = 'started' | 'review' | 'merge'

const ORDER = ['triage', 'backlog', 'unstarted', 'started', 'completed']
const rank = (type: string) => {
  const at = ORDER.indexOf(type)

  return at === -1 ? ORDER.length : at
}

const finished = (type: string) => rank(type) >= rank('completed')
const before = (a: { type: string; position: number }, b: { type: string; position: number }) =>
  rank(a.type) < rank(b.type) || (a.type === b.type && a.position < b.position)

const ofType = (team: TeamStates, type: string) =>
  team.states.nodes.filter((each) => each.type === type).sort((a, b) => a.position - b.position)

const automation = (team: TeamStates, event: 'review' | 'merge') =>
  team.gitAutomationStates.nodes.find((each) => each.event === event && !each.targetBranch)?.state

function targetOf(team: TeamStates, stage: Stage): State | undefined {
  if (stage === 'started') return ofType(team, 'started')[0]
  if (stage === 'merge') return automation(team, 'merge') ?? ofType(team, 'completed')[0]
  const started = ofType(team, 'started')

  return automation(team, 'review') ?? (started.length > 1 ? started.at(-1) : undefined)
}

/** The state to move to, or null when the issue stays where it is. */
export function nextState(
  team: TeamStates,
  current: State,
  stage: Stage,
  seen: StateSeen | null | undefined,
): State | null {
  const target = targetOf(team, stage)

  // A person who took the issue back is not fought, except by a merge: that is new.
  const takenBack = stage !== 'merge' && seen && before(current, seen)

  if (!target || finished(current.type) || takenBack) return null

  return before(current, target) ? target : null
}
