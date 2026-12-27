// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CronExpressionParser } from 'cron-parser'

import { dateTime, invalid, keys, label, list, row, text } from './convert-input.ts'

import type { MigrationSetup } from '../../../shared/mexerica/bot-migration.ts'
import type { Note, Row } from './convert-input.ts'

type Routines = Pick<MigrationSetup, 'schedules' | 'manualTasks'>
type Context = {
  native: boolean
  note: Note
  flows?: Set<string>
  event?: string
  link?: (message: string) => string | undefined
}

function timeZone(raw: unknown) {
  if (raw == null) return
  const zone = text(raw)

  if (!/^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/u.test(zone)) return
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone })

    return zone
  } catch {
    return
  }
}

function validCron(value: unknown) {
  const cron = text(value).trim()
  const fields = cron.split(/\s+/u)

  if (cron.length > 200 || fields.length !== 5) return
  if (fields.some((part, i) => i !== 2 && i !== 4 && part.includes('?'))) return
  // Hashed fields are random in cron-parser 5 and not supported on the server.
  if (/[Hh]/u.test(cron.replaceAll(/thu/giu, ''))) return
  try {
    CronExpressionParser.parse(cron)

    return cron
  } catch {
    return
  }
}

function integer(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
}

function clock(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/u.test(value)
}

function calendar(s: Row) {
  const only = (...allowed: string[]) =>
    Object.keys(s).every((key) => key === 'kind' || allowed.includes(key))

  if (s.kind === 'hourly' && only('minute') && integer(s.minute, 0, 59))
    return `${String(s.minute)} * * * *`
  if (!clock(s.time)) return
  const [hour, minute] = s.time.split(':').map(Number)
  const start = `${String(minute)} ${String(hour)}`

  if (s.kind === 'daily' && only('time')) return `${start} * * *`
  if (s.kind === 'weekdays' && only('time')) return `${start} * * 1-5`
  if (s.kind === 'weekly' && only('weekday', 'time') && integer(s.weekday, 0, 6))
    return `${start} * * ${String(s.weekday)}`
  if (s.kind === 'monthly' && only('day', 'time') && integer(s.day, 1, 31))
    return `${start} ${String(s.day)} * *`
}

function expression(schedule: Row, native: boolean) {
  if (schedule.kind === 'cron' || (!native && schedule.kind === 'custom')) {
    if (Object.keys(schedule).length === 2 && typeof schedule.expression === 'string')
      return validCron(schedule.expression)

    return
  }

  return calendar(schedule)
}

function duration(s: Row) {
  if (integer(s.seconds, 1, 31_536_000)) return `${String(s.seconds)}s`
  if (!integer(s.amount, 1, 31_536_000)) return
  const amount = String(s.amount)

  if (s.unit === 'minutes') return `${amount}min`
  if (s.unit === 'hours') return `${amount}h`
  if (s.unit === 'days') return `${amount}d`
}

function once(s: Row) {
  if (typeof s.date !== 'string' || !/^\d{4}-\d\d-\d\d$/u.test(s.date)) return dateTime(s.at)

  return clock(s.time) ? `${s.date} ${s.time}` : s.date
}

function details(task: Row, schedule: Row, zone?: string, cron?: string) {
  const start =
    schedule.anchorAt ??
    schedule.startsAt ??
    schedule.startAt ??
    schedule.anchor ??
    task.startsAt ??
    task.startAt
  const end = dateTime(task.endsAt ?? schedule.endsAt)
  const parts = [
    schedule.kind === 'interval' ? duration(schedule) : cron,
    once(schedule),
    dateTime(start),
    end ? `→ ${end}` : '',
    zone,
  ]

  return parts.filter(Boolean).join(' · ')
}

function blocked(task: Row) {
  return [
    'endsAt',
    'startsAt',
    'startAt',
    'checkScript',
    'limitPolicy',
    'missedPolicy',
    'runIn',
  ].some((key) => task[key] != null)
}

function pending(kind: unknown, flow: boolean, zone?: string) {
  if (flow) return 'flow'
  if (kind === 'event' || kind === 'webhook') return 'event'
  if (kind === 'interval' || kind === 'once') return kind

  return zone ? 'unsupported' : 'timezone'
}

function readTask(task: Row, native: boolean, forced?: string) {
  const requested = native ? task.requestedEnabled : task.active

  if (requested !== undefined && typeof requested !== 'boolean') invalid()
  const name = label(task.name)
  const prompt = text(native ? task.prompt : task.instruction)
  const schedule = task.schedule == null && forced ? {} : row(task.schedule)

  if (!forced) label(schedule.kind)
  const zone = timeZone(native ? task.timeZone : task.timezone)
  const cron = expression(schedule, native)

  return { name, prompt, schedule, zone, cron }
}

function convertTask(task: Row, context: Context, key: string, forced?: string) {
  const { native, flows, link } = context
  const { name, prompt, schedule, zone, cron } = readTask(task, native, forced)
  const flow = typeof task.key === 'string' && Boolean(flows?.has(task.key))
  const reason = forced ?? pending(schedule.kind, flow, zone)
  const linked = link ? link(prompt) : prompt

  if (name.length > 120 || prompt.length > 8000) return
  if (zone && cron && linked?.trim() && !forced && !flow && !blocked(task)) {
    return {
      key,
      name,
      prompt: linked,
      requestedEnabled: false,
      timeZone: zone,
      schedule: { kind: 'cron' as const, expression: cron },
    }
  }

  return {
    name,
    prompt,
    reason: [reason, details(task, schedule, zone, cron)].filter(Boolean).join(' '),
  }
}

export function routines(owner: Row, context: Context) {
  const { note, native, event } = context
  const result: Routines = { schedules: [], manualTasks: [] }
  const next = keys('routine')
  const entries = native ? owner.schedules : owner.routines
  const add = (value: unknown, forced?: string) => {
    const task = row(value)
    const key = task.key == null ? '' : label(task.key)
    const item = convertTask(task, context, next(key), forced)

    if (!item) note('routine', 'limit')
    else if (item.schedule) result.schedules.push(item)
    else if (result.manualTasks.length >= 100) note('routine', 'limit')
    else result.manualTasks.push(item)
  }

  if (entries === undefined) note('routine', 'missing')
  for (const task of list(entries)) add(task)
  if (native) {
    for (const task of list(owner.manualTasks)) add(task, 'manual')
  } else {
    for (const task of list(owner.oneTimeRoutines)) add(task, 'once')
    for (const task of list(owner.webhookRoutines)) add(task, 'event')
    if (event) add({ name: 'EVENT-TASKS.md', instruction: event }, 'event')
  }
  note('routine', 'limit', result.schedules.length - 64)

  return result
}
