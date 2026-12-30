import { readLocalStorage, writeLocalStorage } from '../../app/localStorage.ts'

import type { Visit } from './rule.ts'

/** The oldest visits are forgotten past this many conversations. */
export const MAX_VISITS = 300

export const isLooking = () => document.visibilityState !== 'hidden' && document.hasFocus()

/** Per account, so two people on one computer never see each other's. */
const keyOf = (userId: string) => `mexerica.whereYouLeftOff.${userId}`

function readAll(userId: string): Record<string, Visit> {
  try {
    const saved: unknown = JSON.parse(readLocalStorage(keyOf(userId)) ?? '{}')

    return saved && typeof saved === 'object' && !Array.isArray(saved)
      ? (saved as Record<string, Visit>)
      : {}
  } catch {
    return {}
  }
}

export function readVisit(userId: string, sessionId: string): Visit | undefined {
  const visit = readAll(userId)[sessionId]

  return typeof visit?.at === 'number' ? visit : undefined
}

/** Read again before each write: another window may have saved its own conversations. */
export function saveVisit(userId: string, sessionId: string, visit: Visit) {
  const kept = Object.entries({ ...readAll(userId), [sessionId]: visit })
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, MAX_VISITS)

  writeLocalStorage(keyOf(userId), JSON.stringify(Object.fromEntries(kept)))
}
