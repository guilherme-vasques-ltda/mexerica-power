import { z } from 'zod'

import { AppError } from '@/lib/errors'

export const RECEIPT_WINDOW_MS = 86_400_000
export const MAX_RECEIPTS = 4_000
export const MAX_PEOPLE = 500
const MAX_DATES = 20
const MAX_ROUTINES = 20

export const MAX_LOG = 30
export const MAX_LOG_TEXT = 400

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

export function validMonthDay(month: number, day: number, year: number | null) {
  const last = month === 2 && year !== null && !isLeap(year) ? 28 : (DAYS[month - 1] ?? 0)

  return day >= 1 && day <= last
}

export const civilDay = z
  .string()
  .regex(/^[1-9]\d{3}-\d{2}-\d{2}$/u)
  .refine((value) => {
    const parsed = new Date(`${value}T00:00:00Z`)

    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
  })

const id = z.string().uuid()
const label = z.string().trim().min(1).max(80)
const namedDate = z
  .object({
    id,
    label,
    month: z.number().int().min(1).max(12),
    day: z.number().int().min(1).max(31),
    year: z.number().int().min(1000).max(9999).nullable(),
  })
  .strict()
  .refine(({ month, day, year }) => validMonthDay(month, day, year), {
    message: 'Impossible date',
  })
const routine = z
  .object({
    id,
    label,
    unit: z.enum(['day', 'week', 'month', 'year']),
    every: z.number().int().min(1).max(365),
    start: civilDay,
    lastDone: civilDay.nullable(),
    paused: z.boolean(),
  })
  .strict()
/** One dated line on a contact: what was learned and, when it came from a chat, which one. */
const logEntry = z
  .object({
    id,
    at: z.string().datetime(),
    text: z.string().trim().min(1).max(MAX_LOG_TEXT),
    sessionId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,128}$/u)
      .optional(),
  })
  .strict()
const unique = (rows: { id: string }[]) => new Set(rows.map((row) => row.id)).size === rows.length

export const fields = z
  .object({
    name: z.string().trim().min(1).max(120),
    relation: z.string().trim().max(60),
    notes: z.string().max(4_000),
    contact: z.string().trim().max(200).optional(),
    dates: z.array(namedDate).max(MAX_DATES).refine(unique),
    routines: z.array(routine).max(MAX_ROUTINES).refine(unique),
    /** Only on servers that announce `personLog`; an older app leaves it out and keeps it. */
    log: z.array(logEntry).max(MAX_LOG).refine(unique).optional(),
  })
  .strict()

const base = {
  id,
  opId: z.string().regex(/^\d{13}-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u),
}
const update = { ...base, baseRev: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }

export const operation = z.discriminatedUnion('kind', [
  z.object({ ...base, kind: z.literal('person.create'), fields }).strict(),
  z.object({ ...update, kind: z.literal('person.edit'), fields }).strict(),
  z.object({ ...update, kind: z.literal('person.delete') }).strict(),
])

export type Operation = z.infer<typeof operation>
export type Fields = z.infer<typeof fields>
export type LogEntry = z.infer<typeof logEntry>
export type Person = Fields & { id: string; rev: number }
export type Snapshot = { revision: number; people: Person[] }
export type Result = { revision: number }
export type Receipt = { opId: string; fingerprint: string; result: Result }
export type RecordState = Snapshot & { receipts: Receipt[] }
export const emptySnapshot = (): Snapshot => ({ revision: 0, people: [] })

export function notFound(): never {
  throw new AppError(404, 'not_found', 'Not found')
}

function conflict(): never {
  throw new AppError(
    409,
    'personal_people_conflict',
    'This person has changed. Reload and try again.',
  )
}

export function capacity(): never {
  throw new AppError(409, 'personal_people_capacity', 'The people pilot limit has been reached.')
}

export function apply(snapshot: Snapshot, command: Operation): Snapshot {
  const revision = snapshot.revision + 1
  const people = [...snapshot.people]
  const index = people.findIndex((person) => person.id === command.id)
  const person = people[index]

  if (command.kind === 'person.create') {
    if (person) conflict()
    if (people.length >= MAX_PEOPLE) capacity()
    people.push({ ...command.fields, id: command.id, rev: revision })

    return { revision, people }
  }
  if (!person) return notFound()
  if (person.rev !== command.baseRev) conflict()
  if (command.kind === 'person.edit')
    people[index] = { ...person, ...command.fields, id: person.id, rev: revision }
  else people.splice(index, 1)

  return { revision, people }
}
