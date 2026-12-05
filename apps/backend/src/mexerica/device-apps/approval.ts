// The card for a device app change or the location (MEP-194). It parks the turn like any other
// decision and resumes on the answer. Unlike Computer Use, Full Access never skips it: the
// person asked to confirm every change and every location read.
import { randomUUID } from 'node:crypto'

import { createMiddleware } from 'hono/factory'

import { registerPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { OPENAB_PERMISSION_DECISION_TIMEOUT_MS } from '@/lib/claude-code-preview/openab-permission-bridge'
import { awaitDecisionOnce } from '@/lib/claude-code-preview/preview-tools/decision-wait'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'
import { AppError } from '@/lib/errors'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { AuthVariables } from '@/middleware/auth'

export const DEVICE_APP_TOOL = 'device_app'

/** Every device app card's id starts so; the gate below knows them by it. */
export const DEVICE_APP_CARD_PREFIX = 'mexerica-device-app-'

/** The Nuphos route where a conversation's owner answers a tool approval card. */
export const DEVICE_APP_APPROVAL_PATH = '/conversations/:sessionId/tool-approvals/:toolCallId'

/**
 * Only the person in the app answers a device app card: a CLI token, an agent's run or a preview
 * runtime acting as the owner is refused, so a bot can never approve its own change.
 */
export const deviceAppApprovalGate = createMiddleware<{ Variables: AuthVariables }>(
  async (c, next) => {
    if (
      c.req.param('toolCallId')?.startsWith(DEVICE_APP_CARD_PREFIX) &&
      (!c.get('sessionId') ||
        c.get('cliToken') ||
        c.get('agentRun') ||
        c.get('previewConversationOwnerUserId'))
    )
      throw new AppError(403, 'session_required', 'Answer this card in the app')
    await next()
  },
)

export type DeviceAppCard = {
  app: string
  operation: string
  device: string
  arguments: Record<string, unknown>
}

export type DeviceAppApprovalDeps = {
  publish: typeof publishPreviewFrame
  register: typeof registerPreviewWait
  await: typeof awaitDecisionOnce
  timeoutMs: number
}

const defaults: DeviceAppApprovalDeps = {
  publish: publishPreviewFrame,
  register: registerPreviewWait,
  await: awaitDecisionOnce,
  timeoutMs: OPENAB_PERMISSION_DECISION_TIMEOUT_MS,
}

/** True only when the person approved this one change in its card. */
export async function approveDeviceAppCall(
  ctx: PreviewToolContext,
  card: DeviceAppCard,
  deps: DeviceAppApprovalDeps = defaults,
): Promise<boolean> {
  const toolCallId = `${DEVICE_APP_CARD_PREFIX}${randomUUID()}`
  const publish = (frame: Record<string, unknown>) =>
    deps.publish(ctx, { toolCallId, ...frame }).catch(() => undefined)

  await publish({
    type: 'tool-input-available',
    toolName: DEVICE_APP_TOOL,
    input: { mexericaDeviceApp: card },
  })
  await deps.register({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId: toolCallId,
    kind: 'authorization-rule',
  })
  await publish({ type: 'tool-approval-request', approvalId: toolCallId })
  const outcome = await deps.await({
    userId: ctx.userId,
    sessionId: ctx.sessionId,
    waitId: toolCallId,
    kind: 'authorization-rule',
    timeoutMs: deps.timeoutMs,
  })
  const approved = outcome.status === 'decided' && outcome.decision.payload.decision === 'approved'

  await publish(
    approved
      ? { type: 'tool-output-available', output: { approved } }
      : { type: 'tool-output-error', errorText: 'Not approved' },
  )

  return approved
}
