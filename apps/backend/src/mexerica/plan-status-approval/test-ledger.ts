import { MAX_CONSENT_USES } from './ledger'

import type { Ledger, Receipt } from './ledger'

export function memoryLedger() {
  const rows = new Map<string, Receipt>()
  const ledger: Ledger & {
    fail: boolean
    beforeReplace?: (before: Receipt, after: Receipt) => Promise<void>
  } = {
    fail: false,
    async insert(row) {
      check()
      if (rows.has(row._id) || [...rows.values()].some((r) => r.requestKey === row.requestKey))
        return false
      rows.set(row._id, structuredClone(row))

      return true
    },
    async get(id) {
      check()

      return structuredClone(rows.get(id) ?? null)
    },
    async byUse(key) {
      check()

      return structuredClone(
        [...rows.values()].find((row) => row.uses.some((use) => use.key === key)) ?? null,
      )
    },
    async reservedIn(turn, now) {
      check()

      return structuredClone(
        [...rows.values()].filter((row) =>
          row.uses.some(
            (use) =>
              use.turn === turn && use.startedAt === undefined && (use.reservedUntil ?? 0) > now,
          ),
        ),
      )
    },
    async standing({ teamId, userId, botId, now, scopeKey }) {
      check()

      return structuredClone(
        [...rows.values()]
          .filter(
            (row) =>
              row.scope.teamId === teamId &&
              row.scope.userId === userId &&
              row.scope.botId === botId &&
              row.answer === 'sevenDays' &&
              (row.expiresAt ?? 0) > now &&
              row.revokedAt === undefined &&
              row.activeKey !== undefined &&
              (!scopeKey || scopeKey === row.activeKey),
          )
          .sort((a, b) => (b.expiresAt ?? 0) - (a.expiresAt ?? 0)),
      )
    },
    async clearInactive(scopeKey, now) {
      check()
      for (const [id, row] of rows) {
        if (
          row.activeKey !== scopeKey ||
          (row.uses.length < MAX_CONSENT_USES && (row.expiresAt ?? Infinity) > now)
        )
          continue
        const { activeKey: _activeKey, ...expired } = row

        rows.set(id, { ...expired, version: row.version + 1 })
      }
    },
    async replace(before, after) {
      await ledger.beforeReplace?.(before, after)
      check()
      if (
        rows.get(before._id)?.version !== before.version ||
        [...rows.values()].some(
          (row) =>
            row._id !== before._id &&
            ((after.activeKey !== undefined && row.activeKey === after.activeKey) ||
              row.uses.some(({ key }) => after.uses.some((use) => use.key === key))),
        )
      )
        return false
      rows.set(before._id, structuredClone(after))

      return true
    },
  }

  function check() {
    if (ledger.fail) throw new Error('Synthetic audit failure')
  }

  return ledger
}
