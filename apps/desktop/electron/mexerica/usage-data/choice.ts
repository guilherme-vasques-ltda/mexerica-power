// What this computer keeps about usage data: the answer, and how many days the app was used, to
// know when to ask. It stays in this file and is never sent.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

/** Days of use before the question. */
export const ASK_AFTER_DAYS = 3

export type Saved = {
  /** Missing until the question was shown or the setting changed. */
  send?: boolean
  days: number
  lastDay: string
}

const EMPTY: Saved = { days: 0, lastDay: '' }

export function readSaved(file: string): Saved {
  try {
    const { send, days, lastDay } = JSON.parse(readFileSync(file, 'utf8')) as Partial<Saved>

    return {
      ...(typeof send === 'boolean' ? { send } : {}),
      days: typeof days === 'number' && days > 0 ? days : 0,
      lastDay: typeof lastDay === 'string' ? lastDay : '',
    }
  } catch {
    return { ...EMPTY }
  }
}

export function writeSaved(file: string, saved: Saved): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(saved), { mode: 0o600 })
}

const two = (n: number) => String(n).padStart(2, '0')

export const localDay = (now: Date) =>
  `${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())}`

/** `saved` with today counted, or null when today already was. */
export function countDay(saved: Saved, today: string): Saved | null {
  return saved.lastDay === today ? null : { ...saved, days: saved.days + 1, lastDay: today }
}

export const shouldAsk = (saved: Saved) => saved.send === undefined && saved.days >= ASK_AFTER_DAYS
