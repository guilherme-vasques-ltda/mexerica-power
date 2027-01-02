// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'
import { z } from 'zod'

import { config } from '@/config'
import { getConversationBySessionId } from '@/lib/agent/db'
import { canOpenDevice } from '@/lib/agent/devices/box-access'
import { tunnelBus } from '@/lib/agent/devices/local-runtime/bus'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import { DeviceRuntimeSocket } from '@/lib/agent/devices/local-runtime/socket'
import { isActiveTeamMember } from '@/lib/agent/devices/store'
import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'
import { toolError } from '@/lib/mcp/protocol'

import { managedBrowserBinding } from './policy'

import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { ToolResult } from '@/lib/mcp/protocol'

const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('status') }),
  z.strictObject({ action: z.literal('tabs') }),
  z.strictObject({ action: z.literal('open'), url: z.string().max(4096) }),
  z.strictObject({
    action: z.literal('navigate'),
    url: z.string().max(4096),
    tab: z.number().int().positive(),
  }),
  z.strictObject({ action: z.enum(['look', 'close']), tab: z.number().int().positive() }),
])
const result = z.object({
  t: z.literal('result'),
  result: z.object({
    isError: z.boolean().optional(),
    content: z.array(z.object({ type: z.literal('text'), text: z.string().max(5000) })).max(1),
  }),
})
const display = z.object({
  tab: z.number().int().positive(),
  domain: z
    .string()
    .max(253)
    .regex(/^[a-z0-9][a-z0-9.-]+[a-z0-9]$/i)
    .nullable(),
})

function displayOf(result: ToolResult) {
  const part = result.content[0]

  if (result.isError || part?.type !== 'text') return {}
  try {
    const parsed = display.safeParse(JSON.parse(part.text))

    return parsed.success
      ? { tab: parsed.data.tab, ...(parsed.data.domain ? { domain: parsed.data.domain } : {}) }
      : {}
  } catch {
    return {}
  }
}

const unavailable = () => toolError('The managed browser is unavailable on this computer.')

type Request = z.infer<typeof request>

function send(socket: DeviceRuntimeSocket, body: object, deadline = 29_000): Promise<ToolResult> {
  return new Promise((resolve) => {
    let done = false
    const finish = (value: ToolResult) => {
      if (done) return
      done = true
      clearTimeout(timeout)
      socket.close()
      resolve(value)
    }
    const timeout = setTimeout(() => finish(unavailable()), deadline)

    socket.addEventListener('open', () => socket.send(JSON.stringify(body)))
    socket.addEventListener('close', () => finish(unavailable()))
    socket.addEventListener('message', ({ data }) => {
      try {
        const parsed = typeof data === 'string' && result.safeParse(JSON.parse(data))

        finish(parsed && parsed.success ? parsed.data.result : unavailable())
      } catch {
        finish(unavailable())
      }
    })
    void socket.connect().catch(() => finish(unavailable()))
  })
}

const text = (value: string): ToolResult => ({ content: [{ type: 'text', text: value }] })

/** Undefined delegates to the existing personal browser tool. A managed binding never falls back. */
export async function callManagedBrowser(
  ctx: PreviewToolContext,
  args: Record<string, unknown>,
): Promise<ToolResult | undefined> {
  if (!ctx.runtimeId) return undefined
  const binding = await managedBrowserBinding(ctx.runtimeId, ctx.teamId)

  if (binding.mode !== 'managed') {
    return binding.mode === 'unknown' ? unavailable() : undefined
  }
  const { ref } = binding
  const { runtimeId, callerTurnKey: turn, userId, teamId, sessionId } = ctx

  if (!turn || (ctx.conversationOwnerUserId && ctx.conversationOwnerUserId !== userId))
    return unavailable()

  async function permitted() {
    if (turn !== ctx.turnKey) return false
    const current = await getConversationBySessionId(sessionId)

    return (
      current?.teamId === teamId &&
      current.userId === userId &&
      current.runtimeId === runtimeId &&
      current.claudeCodePreviewContext?.activeTurnKey === turn &&
      (await isActiveTeamMember(userId, teamId)) &&
      (await canOpenDevice(ref.userId, ref.deviceId, userId, teamId))
    )
  }

  if (!(await permitted())) return unavailable()
  if (!config.mexericaManagedBrowser) return capabilityFailure('disabled')
  const parsed = request.safeParse(args)

  if (!parsed.success) {
    return toolError(
      'Only the Agent uses this cloud browser. Use status, tabs, open, navigate, look or close. For a sign-in or human check, stop and ask the person to continue on their own computer.',
    )
  }
  const action: Request = parsed.data
  const presence = runtimePresenceStore()
  const report = await presence.get(ref.userId, ref.deviceId)
  const capability = report?.status?.managedBrowser
  const toolCallId = `nuphos-${randomUUID()}`
  const reportProgress = (frame: Record<string, unknown>) =>
    publishPreviewFrame(ctx, { ...frame, toolCallId }, turn).catch(() => {})
  const owner = ctx.conversationOwnerUserId ?? userId

  await reportProgress({
    type: 'tool-input-available',
    toolName: 'local_browser',
    input: { action: action.action, mode: 'managed' },
  })
  const finish = async (response: ToolResult) => {
    if (!(await permitted())) return unavailable()
    await reportProgress({
      type: 'tool-output-available',
      output: {
        action: action.action,
        mode: 'managed',
        finished: !response.isError,
        ...displayOf(response),
      },
    })

    return response
  }

  if (capability !== 'available') return finish(capabilityFailure(capability))
  if (action.action === 'status')
    return finish(text('The Agent can browse public pages in this conversation.'))

  const response = await send(
    new DeviceRuntimeSocket(
      { ...ref, actorId: userId, teamId, purpose: 'managedBrowser' },
      { bus: tunnelBus(), presence },
    ),
    { t: 'call', ...action, owner, team: teamId, session: sessionId, turn },
  )

  return finish(response)
}

function capabilityFailure(capability: string | undefined): ToolResult {
  if (capability === 'missing') return toolError('Chromium is missing from this managed computer.')
  if (capability === 'unsafe')
    return toolError('This managed computer could not start Chromium with its sandbox.')
  if (capability === 'disabled')
    return toolError('The managed browser is disabled on this computer.')

  return unavailable()
}

/** Closing the turn immediately drops its ephemeral tabs, even if the Agent left one open. */
export async function closeManagedBrowserTurn(
  runtimeId: string,
  teamId: string,
  session: string,
  owner: string,
  actorId: string,
  turn: string,
) {
  if (owner !== actorId) return
  const binding = await managedBrowserBinding(runtimeId, teamId)

  if (binding.mode !== 'managed') return
  const { ref } = binding
  const presence = runtimePresenceStore()
  const report = await presence.get(ref.userId, ref.deviceId)

  if (report?.status?.managedBrowser !== 'available') return
  await send(
    new DeviceRuntimeSocket(
      { ...ref, actorId, teamId, purpose: 'managedBrowser' },
      { bus: tunnelBus(), presence },
    ),
    { t: 'call', action: 'end_turn', owner, team: teamId, session, turn },
    3_000,
  )
}
