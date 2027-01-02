// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { toolError, toolResult } from '@/lib/mcp/protocol'
import {
  explicitPointRequest,
  explicitShapeRequest,
} from '../../../../../packages/skyberga/src/ink-intent.ts'
import { inkMatchesPresentation } from '../../../../../packages/skyberga/src/ink-presentation.ts'
import {
  supportsContractVersion,
  validateInkRequest,
} from '../../../../../packages/skyberga/src/v1.5.ts'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { SkybergaGrant } from '../../../../../packages/skyberga/src/v1.3.ts'

export const inkToolDefinition = {
  name: 'skyberga_ink',
  description:
    'When the user explicitly asks to point or draw, add visual-only shapes in Show me or Act. Never supply text, labels or icons. First send frame: true for window coordinates; then supply frameId, windowId and frameSize with the drawing. It never clicks or types.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      frame: { type: 'boolean' },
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
  readRequest: (ctx: PreviewToolContext) => Promise<string | undefined>
  resolveLink: (
    ctx: PreviewToolContext,
    device: string | undefined,
  ) => Promise<
    | {
        grant: SkybergaGrant
        contractVersion: string
        inkEnabled: boolean
        request: (op: string, fields?: Record<string, unknown>) => Promise<unknown>
      }
    | null
    | undefined
  >
}) {
  const { raw, ctx, enabled, inkEnabled, readRequest, resolveLink } = params
  const { device, ...payload } = raw

  if (
    !enabled() ||
    !inkEnabled() ||
    !ctx.turnKey ||
    ctx.turnOrigin !== 'user' ||
    ctx.turnHuman !== true ||
    (device !== undefined && typeof device !== 'string')
  )
    return toolError('policy_denied')
  const issue = payload.frame === true && Object.keys(payload).length === 1
  const validated = issue ? null : validateInkRequest(payload)

  if (validated && !validated.ok) return toolError(validated.error)
  if (
    validated &&
    (!validated.request.frameId ||
      !validated.request.windowId ||
      !validated.request.frameSize ||
      !inkMatchesPresentation(validated.request.ops, 'suggestion') ||
      validated.request.ops.some((op) => 'keep' in op && op.keep))
  )
    return toolError('ink_target_not_allowed')
  try {
    const text = await readRequest(ctx)

    if (!text || (!explicitPointRequest(text) && !explicitShapeRequest(text)))
      return toolError('policy_denied')
    const live = await resolveLink(ctx, device)

    if (!live) return toolError('policy_denied')
    if (!live.inkEnabled || !supportsContractVersion(live.contractVersion, '1.5')) {
      return toolError('ink_unavailable')
    }
    if ((await readRequest(ctx)) !== text) return toolError('policy_denied')
    if (!validated) {
      const frame: unknown = await live.request('ink-frame', {
        grant: live.grant,
        turnId: ctx.turnKey,
      })
      const candidate = frame as {
        frameId?: unknown
        windowId?: unknown
        frameSize?: { width?: unknown; height?: unknown }
      } | null

      return candidate &&
        typeof candidate.frameId === 'string' &&
        /^[a-f0-9]{32}$/u.test(candidate.frameId) &&
        typeof candidate.windowId === 'number' &&
        Number.isSafeInteger(candidate.windowId) &&
        candidate.windowId > 0 &&
        typeof candidate.frameSize?.width === 'number' &&
        Number.isSafeInteger(candidate.frameSize.width) &&
        candidate.frameSize.width > 0 &&
        typeof candidate.frameSize.height === 'number' &&
        Number.isSafeInteger(candidate.frameSize.height) &&
        candidate.frameSize.height > 0
        ? toolResult({
            frameId: candidate.frameId,
            windowId: candidate.windowId,
            frameSize: { width: candidate.frameSize.width, height: candidate.frameSize.height },
          })
        : toolError('ink_unavailable')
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
