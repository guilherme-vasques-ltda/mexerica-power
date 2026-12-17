import { ObjectId } from 'mongodb'

import { quotaVerdict, TICKET_STATUSES } from './store'

import type { SupportReport, SupportReportStore } from './store'

/** The store in memory, with the same rules as Mongo's. */
export function memoryReportStore() {
  const docs: SupportReport[] = []
  const sent = new Map<string, Date[]>()
  const find = (id: string) => docs.find((doc) => doc._id.toHexString() === id)
  const store: SupportReportStore = {
    create: (report, now, ttlMs) => {
      const doc: SupportReport = {
        ...report,
        _id: new ObjectId(),
        status: 'proposed',
        createdAt: now,
        expiresAt: new Date(now.getTime() + ttlMs),
        purgeAt: new Date(now.getTime() + 86_400_000),
      }

      docs.push(doc)

      return Promise.resolve(doc)
    },
    get: (id) => Promise.resolve(find(id) ?? null),
    decide: (id, userId, to, facts, now) => {
      const doc = find(id)

      if (!doc || doc.userId !== userId || doc.status !== 'proposed' || doc.expiresAt <= now)
        return Promise.resolve(null)
      Object.assign(
        doc,
        { status: to, decidedAt: now },
        to === 'new' ? { sentAt: now, ...facts } : {},
      )
      if (to === 'new') delete doc.purgeAt

      return Promise.resolve({ ...doc })
    },
    expire: (id) => {
      const doc = find(id)

      if (doc?.status === 'proposed') doc.status = 'expired'

      return Promise.resolve()
    },
    setIssue: (id, issue) => {
      const doc = find(id)

      if (doc) doc.issue = issue

      return Promise.resolve()
    },
    list: (filter, limit) => {
      const rows = docs
        .filter((doc) =>
          filter.status
            ? doc.status === filter.status
            : (TICKET_STATUSES as readonly string[]).includes(doc.status),
        )
        .filter((doc) => !filter.before || doc._id.toHexString() < filter.before)
        .sort((a, b) => b._id.toHexString().localeCompare(a._id.toHexString()))

      return Promise.resolve({
        tickets: rows.slice(0, limit),
        next: rows.length > limit ? (rows[limit - 1]?._id.toHexString() ?? null) : null,
      })
    },
    setStatus: (id, status, by, now) => {
      const doc = find(id)

      if (!doc || !(TICKET_STATUSES as readonly string[]).includes(doc.status))
        return Promise.resolve(null)
      Object.assign(doc, { status, statusChangedAt: now, statusChangedBy: by })

      return Promise.resolve({ ...doc })
    },
    consumeQuota: (userId, now) => {
      const list = sent.get(userId) ?? []
      const verdict = quotaVerdict(list, now)

      if (verdict.ok) sent.set(userId, [...list, now])

      return Promise.resolve(verdict)
    },
  }

  return { store, docs }
}
