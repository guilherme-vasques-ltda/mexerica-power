// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toolError, toolResult } from '@/lib/mcp/protocol'
import {
  supportsContractVersion,
  validateInkRequest,
} from '../../../../../packages/skyberga/src/v1.5.ts'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'

export const inkToolDefinition = {
  name: 'skyberga_ink',
  description:
    'Draw visual-only annotations (arrows, boxes, circles, steps, labels, cards, ink) on the active Skyberga target window when contract >= 1.5 and ink is enabled. Never clicks or types.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      frameId: { type: 'string' },
      frameSize: {
        type: 'object',
        additionalProperties: false,
        required: ['width', 'height'],
        properties: { width: { type: 'number' }, height: { type: 'number' } },
      },
      windowId: { type: 'number' },
      ops: { type: 'array' },
      lines: { type: 'array', items: { type: 'string' } },
      device: { type: 'string' },
    },
  },
}

export async function handleSkybergaInk(params: {
  raw: Record<string, unknown>
  ctx: PreviewToolContext
  enabled: () => boolean
  inkEnabled: () => boolean
  resolveLink: (
    ctx: PreviewToolContext,
    device: string | undefined,
  ) => Promise<{
    grant: SkybergaGrant
    contractVersion: string
    inkEnabled: boolean
    request: (op: string, fields?: Record<string, unknown>) => Promise<unknown>
  } | null>
}) {
  const { raw, ctx, enabled, inkEnabled, resolveLink } = params
  const { device, ...payload } = raw

  if (
    !enabled() ||
    !inkEnabled() ||
    !ctx.turnKey ||
    (ctx.turnOrigin && ctx.turnOrigin !== 'user') ||
    (device !== undefined && typeof device !== 'string')
  )
    return toolError('policy_denied')
  const validated = validateInkRequest(payload)

  if (!validated.ok) return toolError(validated.error)
  try {
    const live = await resolveLink(ctx, device)

    if (!live) return toolError('policy_denied')
    if (!live.inkEnabled || !supportsContractVersion(live.contractVersion, '1.5')) {
      return toolError('ink_unavailable')
    }
    const reply = (await live.request('ink', {
      grant: live.grant,
      request: validated.request,
      turnId: ctx.turnKey,
    })) as {
      ok?: boolean
      error?: string
      drawnIds?: string[]
      modelMessage?: string
    } | null

    if (!reply || reply.ok !== true) {
      return toolError(typeof reply?.error === 'string' ? reply.error : 'ink_unavailable')
    }

    return toolResult({
      ok: true,
      drawnIds: Array.isArray(reply.drawnIds) ? reply.drawnIds : [],
      message: typeof reply.modelMessage === 'string' ? reply.modelMessage : 'Ink updated.',
    })
  } catch {
    return toolError('comm_error')
  }
}
