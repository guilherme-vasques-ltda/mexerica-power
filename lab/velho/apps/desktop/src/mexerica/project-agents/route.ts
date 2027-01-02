// Which of a message's @ chips are Agents of this conversation, and where the message goes
// (MEP-2961): with nobody cited, or only the project's own Agent, it is sent as always.
import type { ProjectCast } from './cast'

type Cast = Pick<ProjectCast, 'own' | 'agents'>

const CHIP = /^agent:wake:(.+)$/u

export const citedId = (chip: string) => CHIP.exec(chip)?.[1]

export function citedIn(cast: Cast, chips: readonly string[]) {
  const named = chips.flatMap((chip) => citedId(chip) ?? [])

  return {
    agentIds: [
      ...new Set(named.filter((id) => cast.agents.some((agent) => agent.sessionId === id))),
    ],
    own: named.includes(cast.own.sessionId),
  }
}

/** The chips that stay with a message that goes on to the project's own Agent. */
export const otherChips = <T extends { id: string }>(chips: T[] | undefined) =>
  chips?.filter(({ id }) => !citedId(id))
