import { ObjectId } from 'mongodb'

import { usageEvents } from '../metering/events'

import { roster } from './roster'
import { isRecordId } from './profiles'
import { modelInfo, publicModel } from './provider-labels'

import type { Operation, OperationResult } from './operations'

import { agentDevices } from '@/lib/agent/devices/store'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { teams, users } from '@/lib/identity/shared'

const iso = (date?: Date) => (date instanceof Date ? date.toISOString() : null)
const invalid: OperationResult = { status: 400, body: { error: { code: 'invalid_id' } } }

async function details(id: string, now: Date) {
  const userId = new ObjectId(id)
  const since = new Date(now.getTime() - 30 * 86400000)
  const [memberships, devices, calls, account] = await Promise.all([
    teams()
      .find(
        { 'members.userId': userId },
        {
          projection: { name: 1, ownerID: 1, deletedAt: 1, members: 1 },
        },
      )
      .toArray(),
    agentDevices()
      .find(
        { userId: id },
        {
          projection: {
            'agents.provider': 1,
            'agents.signedIn': 1,
            'box.provider': 1,
            lastSeenAt: 1,
          },
        },
      )
      .toArray(),
    usageEvents()
      .aggregate<{
        _id: { provider: string; model: string | null; key: string; actor: boolean }
        at: Date
      }>([
        {
          $match: {
            $or: [{ actorUserId: id }, { payerUserId: id }],
            status: 'ok',
            at: { $gte: since, $lte: now },
          },
        },
        {
          $group: {
            _id: {
              provider: '$provider',
              model: '$model',
              key: '$keySource',
              actor: { $eq: ['$actorUserId', id] },
            },
            at: { $max: '$at' },
          },
        },
        { $sort: { at: -1 } },
        { $limit: 101 },
      ])
      .toArray(),
    users().findOne(
      { _id: userId, deletedAt: { $exists: false } },
      {
        projection: { mexericaBlockedAt: 1, moderationSuspendedAt: 1 },
      },
    ),
  ])

  if (!account) return {}

  return {
    memberships: memberships.flatMap((t) =>
      t.members
        .filter((m) => m.userId.equals(userId))
        .map((m) => ({
          id: t._id.toHexString(),
          name: t.name,
          role: m.role,
          owner: t.ownerID?.equals(userId) ?? false,
          joinedAt: iso(m.joinedAt),
          leftAt: iso(m.deletedAt),
          closedAt: iso(t.deletedAt),
          access:
            t.deletedAt || m.deletedAt
              ? 'removed'
              : account.mexericaBlockedAt || account.moderationSuspendedAt
                ? 'blocked'
                : 'active',
        })),
    ),
    agents: devices.flatMap((d) =>
      (d.agents ?? []).map((a) => ({
        provider:
          OPENAB_PROVIDERS.find((p) => p === a.provider) ??
          (a.provider === 'mexerica-engine' ? a.provider : 'custom'),
        signedIn: a.signedIn,
        seenAt: iso(d.lastSeenAt),
        hosting: d.box?.provider ? 'managed' : 'device',
      })),
    ),
    calls: calls.slice(0, 100).map((row) => ({
      ...modelInfo(row._id.provider, publicModel(row._id.model)),
      api: publicModel(row._id.provider),
      model: publicModel(row._id.model),
      attribution: row._id.actor ? 'actor' : 'payer',
      key: row._id.key === 'ours' || row._id.key === 'own' ? row._id.key : null,
      at: iso(row.at),
    })),
    more: calls.length > 100,
  }
}
export function directoryOperations(termHmac: (term: string) => string): Record<string, Operation> {
  return {
    'POST /v1/people/teams': {
      action: 'people.teams',
      capability: 'people.read',
      limit: 'search',
      run: async ({ body }) => {
        const before = body.before
        const query = typeof body.query === 'string' ? body.query.trim() : ''

        if (
          (body.query !== undefined && typeof body.query !== 'string') ||
          query.length > 100 ||
          (before !== undefined && !isRecordId(before))
        )
          return invalid
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')
        const rows = await teams()
          .find(
            {
              ...(before ? { _id: { $lt: new ObjectId(before) } } : {}),
              ...(query
                ? {
                    $or: [
                      { name: { $regex: escaped, $options: 'i' } },
                      ...(isRecordId(query) ? [{ _id: new ObjectId(query) }] : []),
                    ],
                  }
                : {}),
            },
            { projection: { name: 1, createdAt: 1, deletedAt: 1 } },
          )
          .sort({ _id: -1 })
          .limit(51)
          .toArray()
        const items = rows.slice(0, 50).map((t) => ({
          id: t._id.toHexString(),
          name: t.name,
          createdAt: iso(t.createdAt),
          deletedAt: iso(t.deletedAt),
        }))

        return {
          body: { items, next: rows.length > 50 ? items.at(-1)?.id : null },
          ...(query ? { termHmac: termHmac(query) } : {}),
        }
      },
    },
    'POST /v1/people/details': {
      action: 'people.details',
      capability: 'people.read',
      limit: 'read',
      run: async ({ body, now }) => {
        if (!isRecordId(body.id)) return invalid
        const id = body.id.toLowerCase()

        return { body: await details(id, now), target: { kind: 'account', id } }
      },
    },
    'POST /v1/people/team': {
      action: 'people.team',
      capability: 'people.read',
      limit: 'read',
      run: async ({ body }) => {
        if (!isRecordId(body.id)) return invalid
        const id = body.id.toLowerCase()

        return { body: { team: await roster(id) }, target: { kind: 'team', id } }
      },
    },
  }
}
