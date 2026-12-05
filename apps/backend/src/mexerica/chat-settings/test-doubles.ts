import { ObjectId } from 'mongodb'

import { botName } from './catalog-bot'
import { held } from './store'

import type { Editable, ResolvedSetting } from './catalog'
import type { ProposalStore, SettingProposal } from './store'

/** An in-memory proposal store with the Mongo store's single-use rules. */
export function memoryProposalStore(): ProposalStore & { rows: Map<string, SettingProposal> } {
  const rows = new Map<string, SettingProposal>()

  return {
    rows,
    create: (proposal, now, ttlMs) => {
      const doc: SettingProposal = {
        ...proposal,
        _id: new ObjectId(),
        status: 'open',
        createdAt: now,
        expiresAt: new Date(now.getTime() + ttlMs),
      }

      rows.set(doc._id.toHexString(), doc)

      return Promise.resolve(doc)
    },
    get: (id) => Promise.resolve(rows.get(id) ?? null),
    openCount: (sessionId, now) =>
      Promise.resolve(
        [...rows.values()].filter(
          (row) => row.sessionId === sessionId && row.status === 'open' && row.expiresAt > now,
        ).length,
      ),
    markCarded: (id, now) => {
      const row = rows.get(id)

      if (!row || row.status !== 'open' || row.expiresAt <= now || row.carded)
        return Promise.resolve(false)
      rows.set(id, { ...row, carded: true })

      return Promise.resolve(true)
    },
    claim: (id, by, to, now) => {
      const row = rows.get(id)

      if (!row || row.forUserId !== by.userId || row.status !== 'open' || row.expiresAt <= now)
        return Promise.resolve(null)
      if (
        to === 'executing' &&
        [...rows.values()].some(
          (other) => other.running === row.lock && other.status === 'executing',
        )
      )
        return Promise.resolve('busy' as const)
      const next: SettingProposal = {
        ...row,
        status: to,
        requestId: by.requestId,
        decidedBy: by.userId,
        decidedAt: now,
        ...(by.client ? { client: by.client } : {}),
        ...(to === 'executing' ? { running: row.lock } : { finishedAt: now }),
      }

      rows.set(id, next)

      return Promise.resolve(next)
    },
    release: (id, now) => {
      const row = rows.get(id)

      if (row?.status === 'open')
        rows.set(id, {
          ...row,
          status: 'refused',
          result: { status: 0, code: 'answered_without_card' },
          finishedAt: now,
        })

      return Promise.resolve(!held(row ?? null, now))
    },
    reopen: (id) => {
      const row = rows.get(id)

      if (
        ((row?.status === 'executing' || row?.status === 'refused') && row.decidedBy) ||
        (row?.status === 'failed' && row.result?.code === 'expired')
      ) {
        const {
          running: _running,
          requestId: _requestId,
          decidedBy: _decidedBy,
          decidedAt: _decidedAt,
          client: _client,
          finishedAt: _finishedAt,
          result: _result,
          ...rest
        } = row

        rows.set(id, { ...rest, status: 'open' })
      }

      return Promise.resolve()
    },
    expire: (id, now) => {
      const row = rows.get(id)

      if (row?.status !== 'open' || row.expiresAt > now) return Promise.resolve(false)
      rows.set(id, {
        ...row,
        status: 'failed',
        result: { status: 410, code: 'expired' },
        finishedAt: now,
      })

      return Promise.resolve(true)
    },
    finish: (id, status, result, now) => {
      const row = rows.get(id)

      if (row?.status === 'executing') {
        const { running: _running, ...rest } = row

        rows.set(id, { ...rest, status, result, finishedAt: now })
      }

      return Promise.resolve()
    },
  }
}

/** A Bot name setting over a value the test controls. */
export function fakeName(state: { value: string; botId?: string }): Editable {
  const current = (): ResolvedSetting => ({
    targetName: state.value,
    value: state.value,
    display: state.value,
    botId: state.botId ?? 'bot-1',
  })

  return {
    id: 'bot.name',
    kind: 'propose',
    label: botName.label,
    about: 'name',
    read: () => Promise.resolve({ current: state.value }),
    resolve: () => Promise.resolve(current()),
    canonical: (next) => next.trim() || null,
    check: (next, now) => (next === now.value ? 'That is already its name.' : null),
    request: (scope, now, next) => ({
      method: 'PATCH',
      path: `/agent/conversations/${now.botId}/title?teamId=${scope.teamId}`,
      body: { title: next },
    }),
    displayOf: (next) => next,
  }
}
