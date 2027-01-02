import { config } from '@/config'
import { listDeviceExecAudit } from '@/lib/agent/devices/audit'
import { deviceAccessDeps } from '@/lib/agent/devices/box-access'
import { requireCommandManager } from '@/lib/agent/devices/manage-access'
import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'
import { isStaleTurnBoundContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { resolveAvailableLocalExecDevices } from '@/lib/claude-code-preview/preview-tools/local-exec'
import { getConversationBySessionId } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { agentOnlyComputer } from '@/mexerica/managed-browser/policy'

import { accountLimit, defaultAccountLimitDeps } from '../box-accounts/limit'
import { listBoxAccounts } from '../box-accounts/store'
import { sandboxBinding } from '../sandbox/binding'
import { nestedBinding } from '../sandbox-nested'
import { sdkNames } from '../sandbox-providers'
import { routeSandbox } from '../sandbox-router'
import { legacyAllowed } from '../skyberga/legacy'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { SandboxCandidate, SandboxRequest } from '../sandbox-router'

export type Target = SandboxCandidate & {
  label: string
  automatic: boolean
  owner: string
  source:
    | { deviceId: string; binding: string | null }
    | { accountId: string; updatedAt: Date; size?: string }
}

export function describe({ owner: _owner, source, ...target }: Target) {
  return { ...target, ...('accountId' in source ? { size: source.size, mayCharge: true } : {}) }
}

export function choose(targets: Target[], request: SandboxRequest) {
  const match = routeSandbox(
    targets.filter((t) => t.automatic || request.targetId === t.id),
    request,
  )

  return targets.find((t) => t === match)
}

export async function authorized(ctx: PreviewToolContext) {
  if (
    !config.mexericaSandboxRouting ||
    !ctx.teamId ||
    !ctx.turnHuman ||
    ctx.turnOrigin !== 'user' ||
    isStaleTurnBoundContext(ctx, { requireActiveTurn: true }) ||
    (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== ctx.userId)
  )
    return false
  const conversation = await getConversationBySessionId(ctx.sessionId)

  return (
    conversation?.userId === ctx.userId &&
    conversation.teamId === ctx.teamId &&
    (await canReplyIn(conversation, ctx.userId)) &&
    isActiveTeamMember(ctx.userId, ctx.teamId)
  )
}

// Median successful command duration, excluding the time spent waiting for consent.
async function latency(owner: string, id: string, teamId: string) {
  const { entries } = await listDeviceExecAudit(owner, id, { limit: 10 })
  const times = entries
    .flatMap((e) =>
      e.teamId === teamId &&
      e.outcome === 'ok' &&
      e.exitCode === 0 &&
      e.finishedAt &&
      e.dispatchedAt
        ? [e.finishedAt.getTime() - e.dispatchedAt.getTime()]
        : [],
    )
    .filter((t) => t >= 0)
    .sort((a, b) => a - b)

  return times[Math.floor(times.length / 2)]
}

const clean = (label: string) => label.replace(/\p{C}|\s/gu, ' ').slice(0, 80)

async function computers(ctx: PreviewToolContext, only?: string) {
  const { userId, teamId } = ctx
  const devices = await resolveAvailableLocalExecDevices(ctx, 'exec', undefined, true)

  return (
    await Promise.all(
      devices
        .map(async ({ deviceId, label, wake }): Promise<Target[]> => {
          const nestedId = 'nested:' + deviceId

          if (wake || (only && only !== deviceId && only !== nestedId)) return []
          const device = await requireCommandManager(userId, teamId, deviceId, 'exec')
          const owner = device.userId

          if (!(await legacyAllowed(owner, deviceId, ctx))) return []
          const binding = await sandboxBinding(device, teamId)

          if (!binding && device.box) return []
          const kind = binding?.provider ?? 'personal'
          const source = { deviceId, binding: binding?.id ?? null }
          const base = { owner, source, label: clean(label), available: true, automatic: true }
          const options: Target[] = []

          if (
            binding?.provider === 'stock' &&
            (!only || only === nestedId) &&
            binding.id === ((await nestedBinding({ userId, teamId, deviceId })) ?? '')
          ) {
            options.push({
              ...base,
              id: nestedId,
              provider: 'stock',
              kind: 'nested',
              capabilities: ['isolated', 'offline'],
              hourlyUsd: 0,
              priority: 101,
              latencyMs: await latency(owner, nestedId, teamId),
            })
          }
          if (device.allowLocalExec && !agentOnlyComputer(device) && (!only || only === deviceId)) {
            options.push({
              ...base,
              id: deviceId,
              provider: device.driverMachine?.provider ?? kind,
              kind,
              capabilities: ['existing'],
              ...(['personal', 'stock'].includes(kind) ? { hourlyUsd: 0 } : {}),
              latencyMs: await latency(owner, deviceId, teamId),
            })
          }

          return options
        })
        .map((p) => p.catch(() => [])),
    )
  ).flat()
}

async function accounts(ctx: PreviewToolContext, only?: string): Promise<Target[]> {
  const { teamId, userId } = ctx

  if ((await deviceAccessDeps.role(userId, teamId)) !== 'ADMINISTRATOR') return []
  const supported = new Set<string>(sdkNames)
  const accounts = (await listBoxAccounts(teamId)).filter(
    (a) => supported.has(a.provider) && (!only || only === 'account:' + a._id),
  )

  if (!accounts.length) return []
  const deps = defaultAccountLimitDeps()
  const machines = await deps.machines(teamId)
  // Discovery runs the same quota checks but never reserves a creation.
  const fits = accountLimit({
    ...deps,
    accounts: async (_, provider) => accounts.filter((a) => a.provider === provider),
    machines: async () => machines,
    reserve: async () => true,
  })
  const result: Target[] = []

  for (const account of accounts) {
    const {
      _id: accountId,
      provider,
      updatedAt,
      limits: { routing, sizes },
    } = account
    const size = ['small', 'medium', 'large'].find((s) => sizes.includes(s))

    if (!(await fits(ctx, provider, 'create', { accountId, size }))) continue
    const id = 'account:' + accountId

    result.push({
      id,
      provider,
      label: clean(account.label),
      owner: userId,
      kind: 'external',
      available: true,
      automatic: routing?.automatic === true,
      capabilities: ['isolated'],
      source: { accountId, updatedAt, size },
      priority: routing?.priority,
      hourlyUsd: routing?.hourlyUsd,
      latencyMs: routing?.latencyMs ?? (await latency(userId, id, teamId)),
    })
  }

  return result
}

export async function targets(ctx: PreviewToolContext, only?: string) {
  if (!(await authorized(ctx))) return []

  return [...(await computers(ctx, only)), ...(await accounts(ctx, only))]
}
