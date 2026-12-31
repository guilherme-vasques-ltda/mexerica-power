import { locale } from '../../i18n/index.ts'

import { dayIn } from './groups.ts'

import type { Block, Item } from './contract.ts'

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240]

const unit = (name: 'minute' | 'hour') =>
  new Intl.NumberFormat(locale, { style: 'unit', unit: name, unitDisplay: 'short' })
const minuteFormat = unit('minute')
const hourFormat = unit('hour')

export const durationText = (minutes: number) =>
  minutes >= 60 && minutes % 60 === 0
    ? hourFormat.format(minutes / 60)
    : minuteFormat.format(minutes)

export const blockEnd = (block: Pick<Block, 'instant' | 'minutes'>) =>
  new Date(Date.parse(block.instant) + block.minutes * 60_000)

/** The time still set aside for a task, soonest first. */
export const openBlocks = (blocks: readonly Block[], taskId: string) =>
  blocks
    .filter((block) => block.taskId === taskId && block.status === 'open')
    .sort((a, b) => a.instant.localeCompare(b.instant))

/**
 * The open time that touches a civil day of the zone, by task, soonest first. Days are compared,
 * never 24 hours added; time that ends at midnight stays in the day it started.
 */
export function reservedOn(
  blocks: readonly Block[],
  day: string,
  zone: string,
): ReadonlyMap<string, Block[]> {
  const found = new Map<string, Block[]>()

  for (const block of [...blocks].sort((a, b) => a.instant.localeCompare(b.instant))) {
    const last = new Date(blockEnd(block).getTime() - 1)

    if (
      block.status !== 'open' ||
      dayIn(new Date(block.instant), zone) > day ||
      dayIn(last, zone) < day
    )
      continue
    const own = found.get(block.taskId)

    if (own) own.push(block)
    else found.set(block.taskId, [block])
  }

  return found
}

const two = (value: number) => String(value).padStart(2, '0')

/** An instant as the day and hour this computer shows, for the fields that change it. */
export const localTime = (at: Date) => ({
  date: `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}`,
  time: `${two(at.getHours())}:${two(at.getMinutes())}`,
})

/** Where a new one starts: the next full hour today, or 09:00 on the task's day when it is later. */
export function firstTime(task: Pick<Item, 'due'>, now: Date): { date: string; time: string } {
  const next = new Date(now)

  next.setHours(now.getHours() + 1, 0, 0, 0)
  const soonest = localTime(next)

  return task.due && task.due.date > soonest.date ? { date: task.due.date, time: '09:00' } : soonest
}
