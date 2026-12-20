/** People: the contract shared by the Desktop window and its main process. */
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
/** A dated line on a contact; `sessionId` names the chat it came from. */
export type PersonLogEntry = { id: string; at: string; text: string; sessionId?: string }
export type PersonFields = {
  name: string
  relation: string
  notes: string
  /** Only on servers that announce `personExtras`; an older app leaves it out and keeps it. */
  contact?: string
  dates: NamedDate[]
  routines: Routine[]
  /** Only on servers that announce `personLog`; an older app leaves it out and keeps it. */
  log?: PersonLogEntry[]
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
