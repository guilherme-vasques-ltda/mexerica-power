// What a conversation on screen does with an unread mark (MEP-1774). A visit lasts from the moment
// a view of it opens until the last one closes: window focus alone neither starts nor ends one.
type Visit = {
  /** Marked while it was open: nothing here reads it until the person leaves and comes back. */
  held: boolean
  /** Its transcript arrived since it opened, so a mark that comes later is not the one it opened on. */
  shown: boolean
  /** The reply it was marked from when it opened. */
  from?: string
  reopened: boolean
}

const visits = new Map<string, Visit>()

export function startVisit(sessionId: string, from: string | undefined) {
  if (!visits.has(sessionId))
    visits.set(sessionId, { held: false, shown: false, from, reopened: false })
}

export const endVisit = (sessionId: string) => visits.delete(sessionId)
export const isHeld = (sessionId: string) => visits.get(sessionId)?.held === true

/** Holds or releases the visit under way. Returns what puts it back as it was. */
export function holdVisit(sessionId: string, held: boolean): () => void {
  const visit = visits.get(sessionId)

  if (!visit) return () => {}
  const before = { held: visit.held, from: visit.from }

  Object.assign(visit, { held, from: undefined })

  return () => Object.assign(visit, before)
}

/** A newer mark arrived: the one this visit opens on, or one made while it was being watched. */
export function visitMarked(sessionId: string, from: string | undefined) {
  const visit = visits.get(sessionId)

  if (visit?.shown) holdVisit(sessionId, true)
  else if (visit) visit.from = from
}

export function visitShown(sessionId: string) {
  const visit = visits.get(sessionId)

  if (visit) visit.shown = true
}

/** The reply the visit opened on, which keeps its label until the person leaves. */
export const visitedFrom = (sessionId: string) => visits.get(sessionId)?.from

/** Where the open conversation still has to scroll to. */
export function reopenTarget(sessionId: string): string | undefined {
  const visit = visits.get(sessionId)

  return visit?.reopened ? undefined : visit?.from
}

export function reopenDone(sessionId: string) {
  const visit = visits.get(sessionId)

  if (visit) visit.reopened = true
}
