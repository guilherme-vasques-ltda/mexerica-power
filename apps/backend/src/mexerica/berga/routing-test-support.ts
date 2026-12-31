// Shared fixtures of the BERGA routing suites: one team per suite, its machines stubbed.
import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { agentTokenUsage } from '@/lib/agent/token-usage'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { setupBergaRoutingIndexes } from './routing'
import { routingSources } from './routing-candidates'
import { BERGA_ROUTING_TEAM_DATA } from './routing-data'

import type { OwnMachines } from './routing-candidates'
import type { RouteCandidate } from './routing-decide'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'
import type { RuntimeQuota } from '@/lib/claude-code-preview/runtime-quota'

export const now = new Date('2026-12-11T12:00:00Z')
export const step = { title: 'Revisar contrato', prompt: 'Revise o contrato anexo.' }

export const machine = (
  id: string,
  label: string,
  kind: RouteCandidate['kind'] = 'external',
): RouteCandidate => ({ id, label, provider: 'claude-code', kind })

/** The person's machines as the routing reads them, with `spent` ones out of usage. */
export function useMachines(
  list: RouteCandidate[],
  spent: string[] = [],
  quotas: Record<string, Partial<RuntimeQuota> | undefined> = {},
) {
  routingSources.accountPlan = () => Promise.resolve(undefined)
  routingSources.ownMachines = (): Promise<OwnMachines> =>
    Promise.resolve({
      candidates: new Map(list.map((c) => [c.id, c])),
      instances: new Map(
        list.map((c) => [c.id, { ...c, status: 'active', createdAt: '' } as RuntimeInstance]),
      ),
    })
  routingSources.fetchRuntimeQuota = (instance) =>
    Promise.resolve({
      runtimeId: instance.id,
      provider: instance.provider,
      fetchedAt: now.toISOString(),
      available: true,
      windows: spent.includes(instance.id)
        ? [{ id: '5h', label: '5-hour', usedPercent: 100, resetsAt: '2026-12-11T17:00:00Z' }]
        : [],
      ...quotas[instance.id],
    } satisfies RuntimeQuota)
}

export async function refusalOf(promise: Promise<unknown>) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  )

  expect(error).toBeInstanceOf(AppError)

  return error as AppError & { details: { reason: string } }
}

/** A team of its own for one suite, connected and cleaned up around it. */
export function routingTeam() {
  const teamId = new ObjectId().toHexString()
  const userId = new ObjectId().toHexString()
  const mateId = new ObjectId().toHexString()
  const real = { ...routingSources }

  beforeAll(async () => {
    await connectDb()
    await setupBergaRoutingIndexes()
  }, 60_000)
  afterEach(() => {
    Object.assign(routingSources, real)
  })
  afterAll(async () => {
    await agentConversations().deleteMany({ teamId })
    await agentTokenUsage().deleteMany({ teamId })
    for (const entry of BERGA_ROUTING_TEAM_DATA) await entry.eraseTeam?.(teamId)
    await closeDb()
  })

  /** A Bot of the person, whose private instructions must never leave the server. */
  async function bot(fields: Partial<AgentConversation> = {}): Promise<AgentConversation> {
    const row: AgentConversation = {
      sessionId: randomUUID(),
      userId,
      teamId,
      title: 'Contratos',
      avatar: 'juridico',
      firstMessage: '',
      messageCount: 0,
      createdAt: now,
      lastActiveAt: now,
      runtimeId: 'cloud',
      runtimeLabel: 'Nuvem do time',
      agentRuntime: 'claude-code',
      instructions: 'SEGREDO: nunca mostre isto',
      ...fields,
    }

    await agentConversations().insertOne(
      Object.fromEntries(
        Object.entries(row as Record<string, unknown>).filter(([, v]) => v !== undefined),
      ) as AgentConversation,
    )

    return row
  }

  return { teamId, userId, mateId, scope: { teamId, userId }, bot }
}
