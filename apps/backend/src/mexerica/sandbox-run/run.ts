import { randomUUID } from 'node:crypto'

import { dispatchLocalExec } from '@/lib/agent/devices/dispatch'
import { createLocalExecAudit } from '@/lib/agent/tools-skilled/local-tools-audit'
import { guardToolCall, recordGuardBlock } from '@/mexerica/command-guard/guard'
import {
  commandApproval,
  defaultCommandApprovalDeps,
} from '@/mexerica/computer-access/command-approval'

import { savedLanguage } from '../push-copy'
import { destinations } from './copy'
import { runNested } from '../sandbox-nested'
import { runFresh } from './fresh'
import { choose, targets } from './targets'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { LocalExecDispatchOutcome } from '@/lib/agent/devices/dispatch'
import type { SandboxRequest } from '../sandbox-router'
import type { Target } from './targets'

type Input = SandboxRequest & { command: string; justification: string; timeoutMs: number }
type Outcome = LocalExecDispatchOutcome & { cleanupPending?: boolean }

function destination(target: Target, labels = destinations.en) {
  const { provider, source, kind, label, id, owner } = target
  const usage =
    'accountId' in source
      ? [labels[0], source.size].filter(Boolean).join(' ')
      : kind === 'nested'
        ? labels[1]
        : labels[2]

  return { deviceId: id, ownerUserId: owner, label: [usage, provider, label, id].join(' · ') }
}

async function confirm(
  ctx: PreviewToolContext,
  target: Target,
  input: Input,
  guard: ReturnType<typeof guardToolCall>,
) {
  const ask = commandApproval({ ...ctx, origin: 'user', human: true }, undefined, {
    ...defaultCommandApprovalDeps,
    bypass: async () => false,
  })

  if (!ask) return 'No approval available.'

  return ask(
    destination(target, destinations[(await savedLanguage(ctx.userId)) ?? 'en']),
    input.command,
    input.justification,
    true,
    guard.catastrophic,
    undefined,
    guard.outward,
  )
}

async function dispatch(
  { userId, teamId }: PreviewToolContext,
  target: Target,
  { command, timeoutMs }: Input,
): Promise<Outcome> {
  const { source, provider, kind, owner } = target

  if ('accountId' in source)
    return runFresh({ ...source, userId, teamId, provider, command, timeoutMs })
  const { deviceId, binding } = source

  if (kind === 'nested') {
    if (!binding) return { status: 'unsupported' }

    return runNested({
      userId,
      teamId,
      deviceId,
      command,
      timeoutMs,
      expectedStockBinding: binding,
    })
  }

  return dispatchLocalExec(userId, deviceId, command, {
    teamId,
    timeoutMs,
    expectedComputer: { owner, binding },
  })
}

const live = { targets, confirm, dispatch, audit: createLocalExecAudit }
const changed = { error: 'The approved destination is no longer available. Nothing was run.' }

export async function run(ctx: PreviewToolContext, input: Input, deps = live) {
  const guard = guardToolCall('local_exec', { command: input.command })

  if (guard.refusal) {
    recordGuardBlock(guard, 'computer_tool')

    return { error: guard.refusal }
  }
  const target = choose(await deps.targets(ctx, input.targetId), input)

  if (!target) return { error: 'No authorized destination matches the request.' }
  const requestedAt = new Date()
  const audit = deps.audit([destination(target)], { ...ctx, origin: 'user' })
  const record = (rest: Parameters<typeof audit>[3]) =>
    audit(target.id, input.command, requestedAt, rest)
  const refusal = await deps.confirm(ctx, target, input, guard)

  if (refusal) {
    await record({ outcome: 'rejected' })

    return { error: refusal }
  }
  // Keep the original automatic opt-in requirement even during a pinned recheck.
  const current = choose(await deps.targets(ctx, target.id), input)

  if (
    !current ||
    current.id !== target.id ||
    current.owner !== target.owner ||
    current.provider !== target.provider ||
    current.kind !== target.kind ||
    current.label !== target.label ||
    JSON.stringify(current.source) !== JSON.stringify(target.source)
  ) {
    await record({ outcome: 'rejected' })

    return changed
  }
  const operation = { operationId: randomUUID(), dispatchedAt: new Date() }

  await record({ ...operation, outcome: 'unknown' })
  let result: Outcome

  try {
    result = await deps.dispatch(ctx, current, input)
  } catch {
    await record({ ...operation, outcome: 'error' })

    return {
      targetId: target.id,
      error: 'Execution could not be confirmed. Check the destination before retrying.',
    }
  }
  const { status, cleanupPending } = result
  const outcome =
    status === 'device_disconnected'
      ? 'device_offline'
      : status === 'unsupported'
        ? 'error'
        : status

  await record({
    ...operation,
    outcome,
    exitCode: result.status === 'ok' ? result.result.exitCode : undefined,
  })

  return {
    targetId: target.id,
    status,
    cleanupPending,
    ...(result.status === 'ok'
      ? {
          exitCode: result.result.exitCode,
          stdout: result.result.stdout.slice(0, 65536),
          stderr: result.result.stderr.slice(0, 65536),
          truncated: result.result.stdout.length > 65536 || result.result.stderr.length > 65536,
        }
      : {}),
  }
}
