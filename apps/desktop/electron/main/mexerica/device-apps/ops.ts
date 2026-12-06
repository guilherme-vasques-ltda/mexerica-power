// Every operation of the device-apps protocol v1 this computer answers, and the closed list a
// \`call\` frame is checked against before the helper sees it.

import {
  bool,
  contactFields,
  date,
  expected,
  id,
  ids,
  int,
  invalid,
  writeKey,
  limit,
  pick,
  text,
} from './fields.ts'
import { CallError, DEFAULT_LIMIT, DEVICE_APPS, MAX_RANGE_DAYS } from './protocol.ts'

import type { Spec } from './fields.ts'
import type { DeviceApp, HelperRequest } from './protocol.ts'

const DAY_MS = 86_400_000

const ms = (value: unknown) => Date.parse(value as string)

function ordered(start: string, end: string, args: Record<string, unknown>) {
  if (args[start] !== undefined && args[end] !== undefined && ms(args[end]) < ms(args[start]))
    throw invalid(`${end} is before ${start}`)
}

const anyChange = (args: Record<string, unknown>, keys: string[]) => {
  if (!keys.some((key) => args[key] !== undefined)) throw invalid('nothing to change')
}

/** A shorter term would match most of the address book. */
const MIN_CONTACT_QUERY = 2

/** A note is changed or deleted only as it was read: its title and its version. */
const NOTE_READ = expected({ title: text(false), modified: date })

const EVENT_CHANGES = ['title', 'start', 'end', 'allDay', 'location', 'notes']
const REMINDER_CHANGES = ['title', 'due', 'notes', 'completed', 'priority']

/** Every operation this computer answers; `status` is checked apart, for every app at once. */
const OPS: Partial<Record<DeviceApp, Record<string, Spec>>> = {
  calendar: {
    list_calendars: { fields: {} },
    list_events: {
      fields: { from: date, to: date, calendarIds: ids, query: text(false), limit },
      required: ['from', 'to'],
      check: (args) => {
        ordered('from', 'to', args)
        if (ms(args.to) - ms(args.from) > MAX_RANGE_DAYS * DAY_MS)
          throw invalid(`the range is longer than ${String(MAX_RANGE_DAYS)} days`)
      },
    },
    create_event: {
      fields: {
        idempotencyKey: writeKey,
        calendarId: id,
        title: text(true),
        start: date,
        end: date,
        allDay: bool,
        location: text(false),
        notes: text(false),
      },
      required: ['idempotencyKey', 'title', 'start', 'end'],
      check: (args) => ordered('start', 'end', args),
    },
    update_event: {
      fields: {
        idempotencyKey: writeKey,
        id,
        expected: expected({ start: date, title: text(false), modified: date }),
        title: text(true),
        start: date,
        end: date,
        allDay: bool,
        location: text(false),
        notes: text(false),
      },
      required: ['idempotencyKey', 'id', 'expected'],
      check: (args) => {
        ordered('start', 'end', args)
        anyChange(args, EVENT_CHANGES)
      },
    },
    delete_event: {
      fields: {
        idempotencyKey: writeKey,
        id,
        expected: expected({ start: date, title: text(false), modified: date }),
      },
      required: ['idempotencyKey', 'id', 'expected'],
    },
  },
  reminders: {
    list_lists: { fields: {} },
    list_reminders: {
      fields: { listIds: ids, completed: bool, dueBefore: date, query: text(false), limit },
    },
    create_reminder: {
      fields: {
        idempotencyKey: writeKey,
        listId: id,
        title: text(true),
        due: date,
        notes: text(false),
        priority: int(0, 9),
      },
      required: ['idempotencyKey', 'title'],
    },
    update_reminder: {
      fields: {
        idempotencyKey: writeKey,
        id,
        expected: expected({ title: text(false), modified: date }),
        title: text(true),
        due: date,
        notes: text(false),
        completed: bool,
        priority: int(0, 9),
      },
      required: ['idempotencyKey', 'id', 'expected'],
      check: (args) => anyChange(args, REMINDER_CHANGES),
    },
    delete_reminder: {
      fields: {
        idempotencyKey: writeKey,
        id,
        expected: expected({ title: text(false), modified: date }),
      },
      required: ['idempotencyKey', 'id', 'expected'],
    },
  },
  contacts: {
    search_contacts: {
      fields: { query: text(true), fields: contactFields, limit },
      required: ['query'],
      check: (args) => {
        if (Array.from((args.query as string).trim()).length < MIN_CONTACT_QUERY)
          throw invalid(`query needs at least ${String(MIN_CONTACT_QUERY)} characters`)
      },
    },
  },
  notes: {
    search_notes: { fields: { query: text(true), folderId: id, limit }, required: ['query'] },
    read_note: { fields: { id }, required: ['id'] },
    create_note: {
      fields: { idempotencyKey: writeKey, title: text(true), text: text(false), folderId: id },
      required: ['idempotencyKey', 'title', 'text'],
    },
    append_note: {
      fields: { idempotencyKey: writeKey, id, expected: NOTE_READ, text: text(true) },
      required: ['idempotencyKey', 'id', 'expected', 'text'],
    },
    delete_note: {
      fields: { idempotencyKey: writeKey, id, expected: NOTE_READ },
      required: ['idempotencyKey', 'id', 'expected'],
    },
  },
}

const isApp = (value: unknown): value is DeviceApp => DEVICE_APPS.includes(value as DeviceApp)

/**
 * The helper request a `call` frame asks for, or the `CallError` it answers with. Unknown
 * fields in `args` are dropped; the helper never sees a field this list does not name.
 */
function specFor(app: unknown, op: string): Spec {
  const ops = isApp(app) ? OPS[app] : undefined

  if (!ops || !Object.hasOwn(ops, op))
    throw new CallError('unsupported', 'unknown app or operation')

  return ops[op]
}

export function parseCall(frame: Record<string, unknown>): HelperRequest {
  const { app, op } = frame

  if (typeof op !== 'string') throw invalid('op is required')
  if (op === 'status') {
    if (app !== undefined && app !== null && !isApp(app))
      throw new CallError('unsupported', 'unknown app')

    return { app: 'all', op, args: {} }
  }
  const spec = specFor(app, op)
  const raw = frame.args ?? {}

  if (typeof raw !== 'object' || Array.isArray(raw)) throw invalid('args must be an object')
  const args = pick(raw as Record<string, unknown>, spec.fields, spec.required ?? [])

  spec.check?.(args)
  if ('limit' in spec.fields && args.limit === undefined) args.limit = DEFAULT_LIMIT

  return { app: app as DeviceApp, op, args }
}
