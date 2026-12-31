// The one way usage data leaves this computer: the events of shared/mexerica/usage-data.ts, in
// PostHog's batch format, with no account, team, saved identifier or free text.
import { randomUUID } from 'node:crypto'

import { usageProps } from '../../../shared/mexerica/usage-data.ts'

import type { UsageEventName, UsageProps } from '../../../shared/mexerica/usage-data.ts'

const FLUSH_MS = 30_000
const MAX_WAITING = 200
const HOUR_MS = 3_600_000

/** Only the hour: the exact time could be matched with when a conversation was created. */
const thisHour = () => new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS).toISOString()

type Sent = { event: string; timestamp: string; distinct_id: string; properties: UsageProps }

export type SenderOptions = {
  key: string
  host: string
  about: { version: string; platform: string; arch: string }
  /** Whether it may still send: the server can change while a batch waits. */
  allowed: () => boolean
}

export function createUsageSender({ key, host, about, allowed }: SenderOptions) {
  const opening = randomUUID()
  let waiting: Sent[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  const clear = () => {
    clearTimeout(timer)
    timer = undefined
    waiting = []
  }

  /** Sends what is waiting. A batch that does not arrive is dropped, never saved. */
  async function flush(): Promise<void> {
    const batch = waiting

    clear()
    if (!batch.length || !allowed()) return
    try {
      await fetch(new URL('/batch/', host).href, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ api_key: key, batch }),
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(2_000),
      })
    } catch {
      // Usage data never gets in the way of the app.
    }
  }

  return {
    clear,
    flush,
    add(name: UsageEventName, props?: Record<string, unknown>) {
      if (waiting.length >= MAX_WAITING) return
      waiting.push({
        event: name,
        timestamp: thisHour(),
        distinct_id: opening,
        properties: {
          ...usageProps(name, props),
          ...about,
          // No profile of a person, no place from the address, and no address kept.
          $process_person_profile: false,
          $geoip_disable: true,
          $ip: '0.0.0.0',
        },
      })
      timer ??= setTimeout(() => void flush(), FLUSH_MS)
      timer.unref()
    },
  }
}

export type UsageSender = ReturnType<typeof createUsageSender>
