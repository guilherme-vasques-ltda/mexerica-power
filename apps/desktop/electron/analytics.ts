// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Usage data in the main process. Both processes send through here, and only the events and
// fields of shared/mexerica/usage-data.ts pass: a capture of anything else does nothing. It is
// off until the person turns it on, and only while the backend is Mexerica Cloud.
import { isUsageEvent } from '../shared/mexerica/usage-data.ts'

import {
  countDay,
  localDay,
  readSaved,
  shouldAsk,
  writeSaved,
} from './mexerica/usage-data/choice.ts'
import { createUsageSender } from './mexerica/usage-data/sender.ts'

import type { UsageDataState } from '../shared/mexerica/usage-data.ts'
import type { Saved } from './mexerica/usage-data/choice.ts'
import type { UsageSender } from './mexerica/usage-data/sender.ts'

// Both are set when the app is built (vite.config.ts). Without them there is nowhere to send to:
// nothing is counted, asked or sent.
const KEY = process.env.POSTHOG_KEY || ''
const HOST = process.env.POSTHOG_HOST || ''
const CONFIGURED = KEY !== '' && HOST.startsWith('https://')

type Start = {
  /** Where this computer keeps each account's answer. */
  file: string
  version: string
  /** Whether the backend is Mexerica Cloud, now: it can change while the app is open. */
  isCloud: () => boolean
  /** Who is signed in, now, or null. Only used here, to find that account's answer. */
  account: () => string | null
}

let started: Start | null = null
let account: string | null = null
let saved: Saved = { days: 0, lastDay: '' }
let sender: UsageSender | null = null

/** Another account has its own answer and its own random number, and nothing waits across them. */
function followAccount(): void {
  const next = started?.account() ?? null

  if (!started || next === account) return
  sender?.clear()
  sender = null
  account = next
  saved = next === null ? { days: 0, lastDay: '' } : readSaved(started.file, next)
}

function available(): boolean {
  if (!CONFIGURED || !started?.isCloud()) return false
  followAccount()

  return account !== null
}

const sending = () => available() && saved.send === true

/** Until this runs, as in a second copy of the app that quits at once, nothing is sent. */
export function startUsageData(start: Start): void {
  started = start
}

function save(next: Saved): void {
  if (!started || account === null) return
  writeSaved(started.file, account, next)
  saved = next
}

export const usageDataState = (): UsageDataState => ({
  available: available(),
  send: sending(),
  host: CONFIGURED ? new URL(HOST).host : '',
})

export function setUsageData(value: unknown): UsageDataState {
  if (typeof value !== 'boolean') throw new Error('Invalid usage data setting')
  if (!available()) return usageDataState()
  // What was waiting is dropped, and turning it on again starts under a new random number.
  if (!value) {
    sender?.clear()
    sender = null
    saved = { ...saved, send: false }
  }
  save({ ...saved, send: value })

  return usageDataState()
}

/** Whether to ask now. It is saved as a no at once, so the question never comes back. */
export function askUsageData(): boolean {
  if (!available() || !shouldAsk(saved)) return false
  save({ ...saved, send: false })

  return true
}

/** Counts today as a day of use. Called when the app opens and when a window gains focus. */
export function noteUsageDay(now = new Date()): void {
  if (!available()) return
  const month = saved.lastDay.slice(0, 7)
  const next = countDay(saved, localDay(now))

  if (!next) return
  try {
    save(next)
  } catch {
    return
  }
  captureMain('app_used_today', { first_this_month: month !== next.lastDay.slice(0, 7) })
}

export function captureMain(event: string, properties?: Record<string, unknown>): void {
  if (!started || !sending() || !isUsageEvent(event)) return
  sender ??= createUsageSender({
    key: KEY,
    host: HOST,
    about: { version: started.version, platform: process.platform, arch: process.arch },
    allowed: sending,
  })
  sender.add(event, properties)
}

/** Where it broke and the type of error. The message and the stack stay on this computer. */
export function captureMainException(error: unknown, properties?: Record<string, unknown>): void {
  captureMain('app_error', {
    kind: properties?.kind,
    type: error instanceof Error ? error.name : 'Error',
  })
}

export async function shutdownMainAnalytics(): Promise<void> {
  await sender?.flush()
}
