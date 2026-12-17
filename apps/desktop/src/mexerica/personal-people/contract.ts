export const PERSONAL_PEOPLE_PAGE = 'team.personalPeople'

export type PeopleScope = { teamId: string; userId: string; server: string }
export type NamedDate = {
  id: string
  label: string
  month: number
  day: number
  year: number | null
}
export type RoutineUnit = 'day' | 'week' | 'month' | 'year'
export type Routine = {
  id: string
  label: string
  unit: RoutineUnit
  every: number
  start: string
  lastDone: string | null
  paused: boolean
}
export type PersonFields = {
  name: string
  relation: string
  notes: string
  dates: NamedDate[]
  routines: Routine[]
}
export type Person = PersonFields & { id: string; rev: number }
export type PeopleSnapshot = { revision: number; people: Person[] }
export type PeopleCommand =
  | { kind: 'person.create'; id: string; fields: PersonFields }
  | { kind: 'person.edit'; id: string; baseRev: number; fields: PersonFields }
  | { kind: 'person.delete'; id: string; baseRev: number }
export type PeopleOperation = PeopleCommand & { opId: string }
export type PeopleRequest =
  { kind: 'capability' | 'snapshot' } | { kind: 'apply'; operation: PeopleOperation }
export type PeopleReply =
  { ok: true; value: unknown } | { ok: false; status: number; code?: string }

export type PersonalPeopleWindowApi = {
  mexericaPersonalPeople(scope: PeopleScope, request: PeopleRequest): Promise<PeopleReply>
}

export function parseSnapshot(value: unknown): PeopleSnapshot | null {
  if (!value || typeof value !== 'object') return null
  const { revision, people } = value as { revision?: unknown; people?: unknown }

  if (typeof revision !== 'number' || !Array.isArray(people)) return null

  return { revision, people: people as Person[] }
}
