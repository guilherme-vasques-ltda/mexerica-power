import { z } from 'zod'

import { permit } from '../plugins/contract'

import { digest } from './ledger'

import type { Scope } from './ledger'
import type { Connection, RecordPlan } from '../plugins/contract'

const uuid = z.string().uuid()

export const statusInput = z.object({ planId: uuid }).strict()
/** The call as the agent sends it: the display label is the Bot's text and never leaves here. */
export const statusCall = z
  .object({ planId: uuid, label: z.string().max(200).optional() })
  .strict()
  .transform(({ planId }) => ({ planId }))
const id = z.string().min(1).max(200)
const authorityShape = z
  .object({
    teamId: id,
    userId: id,
    botId: id,
    sessionId: id,
    ownerRevision: id,
    policyRevision: id,
    execution: id,
    call: id,
    root: z.literal(true),
    individuallyRestricted: z.literal(false),
    origin: z.literal('owner-private-app'),
    tool: z.literal('plugin_status'),
    args: statusInput,
    botName: z.string(),
  })
  .strict()

export function verifiedAuthority(raw: unknown) {
  const parsed = authorityShape.safeParse(raw)

  return parsed.success ? parsed.data : undefined
}

export type Authority = NonNullable<ReturnType<typeof verifiedAuthority>>
export type Audience = Pick<Scope, 'teamId' | 'userId' | 'botId' | 'sessionId'>

function confirmedStructure(plan: RecordPlan) {
  if (
    plan.state === 'draft' ||
    !Number.isSafeInteger(plan.approvedAt) ||
    !Number.isFinite(Date.parse(plan.createdAt))
  )
    return

  return digest([
    plan.createdAt,
    String(plan.approvedAt),
    plan.action ?? '',
    plan.source?.planId ?? '',
    String(plan.source?.index ?? ''),
    ...plan.steps.map(({ destination, result, after }) =>
      JSON.stringify([destination, result, after]),
    ),
  ])
}

export function checkedTarget(
  authority: Pick<Authority, keyof Audience | 'ownerRevision' | 'policyRevision' | 'args'>,
  plan: RecordPlan,
  connections: Connection[],
): Scope | undefined {
  const { teamId, userId, botId, sessionId, ownerRevision, policyRevision } = authority
  const planId = authority.args.planId
  const destination = plan.steps[0]?.destination
  const planStructure = confirmedStructure(plan)

  if (
    !planStructure ||
    plan.id !== planId ||
    plan.botId !== botId ||
    plan.sessionId !== sessionId ||
    !destination ||
    !uuid.safeParse(destination).success ||
    !plan.steps.every((step) => step.destination === destination) ||
    plan.versions.length !== plan.steps.length ||
    !id.safeParse(plan.revision).success
  )
    return
  const matching = connections.filter((connection) => connection.id === destination)
  const connection = matching[0]

  if (!connection || matching.length !== 1 || !Object.hasOwn(connection.grants, botId)) return
  const grant = connection.grants[botId]
  const binding = permit(connection, botId)

  if (
    (grant !== 'status' && grant !== 'approve') ||
    !id.safeParse(connection.version).success ||
    !id.safeParse(binding).success ||
    !plan.versions.every((version) => version === binding)
  )
    return

  return {
    teamId,
    userId,
    botId,
    sessionId,
    action: 'plugin_status',
    planId,
    planStructure,
    destination,
    connectionVersion: connection.version,
    permit: binding,
    ownerRevision,
    policyRevision,
  }
}

const planState = z.enum(['draft', 'active', 'closed', 'cancelled'])
const status = z.enum([
  'draft',
  'queued',
  'sending',
  'cancelled',
  'running',
  'waiting',
  'completed',
  'failed',
  'stopped',
  'unknown',
])

export function statusOnly(plan: RecordPlan) {
  return {
    planId: plan.id,
    state: planState.parse(plan.state),
    steps: plan.steps.map((step, index) => ({ index, status: status.parse(step.status) })),
  }
}

export type ReadPlan = (audience: Audience, planId: string) => Promise<RecordPlan>
export type ReadConnections = (audience: Audience) => Promise<Connection[]>
