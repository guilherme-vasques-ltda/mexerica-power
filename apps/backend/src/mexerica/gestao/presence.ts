// Who is online: people whose app reached the server a moment ago. An open session is not
// presence; only its last use inside the window is. Sessions note their use at most once a
// minute (TOUCH_RESOLUTION_MS in sessions.ts), so the window is several times that.
import { userSessions } from '@/lib/identity/sessions'

import { signInClient } from '../sign-in-events/client'

import type { SignInApp, SignInSystem } from '../sign-in-events/client'

export const ONLINE_WINDOW_MS = 5 * 60_000

export type Signal = {
  app: SignInApp
  system: SignInSystem | null
  /** The country kept with the session at sign-in; not where the person is now. */
  signInCountry: string | null
  lastSignalAt: string
}

/**
 * The apps in use inside the window, by account, newest signal first. The CLI is left out: it
 * keeps signalling from a server with nobody in front of it.
 */
export async function onlineSignals(now: Date, userIds?: string[]): Promise<Map<string, Signal[]>> {
  const sessions = await userSessions()
    .find(
      {
        ...(userIds ? { userId: { $in: userIds } } : {}),
        expiresAt: { $gt: now },
        lastUsedAt: { $gt: new Date(now.getTime() - ONLINE_WINDOW_MS), $lte: now },
      },
      { projection: { userId: 1, client: 1, userAgent: 1, country: 1, lastUsedAt: 1 } },
    )
    .sort({ lastUsedAt: -1 })
    .toArray()
  const byAccount = new Map<string, Signal[]>()

  for (const session of sessions) {
    const client = signInClient(session)

    if (client.app === 'cli') continue
    const signals = byAccount.get(session.userId) ?? []

    signals.push({
      ...client,
      signInCountry: session.country ?? null,
      lastSignalAt: session.lastUsedAt.toISOString(),
    })
    byAccount.set(session.userId, signals)
  }

  return byAccount
}
