// An unattended check may record or finish its own loop. A reminder id in chat text is never proof.
import { isDeepStrictEqual } from 'node:util'

import { ObjectId } from 'mongodb'

import { DISPATCH_TOOL } from '@/lib/claude-code-preview/preview-tools/antigravity-dispatcher'
import { agentConversations } from '@/lib/agent/db/shared'
import { reminders } from '@/lib/agent/reminders'

import { identified, unambiguousOnce } from '../berga/autonomy-read'
import { internal, externalLinks } from '../internal-audience'

import { reportSchema, resolveSchema } from './input'
import { loops } from './store'

import type { OpenAbPermissionRequest } from '@/lib/claude-code-preview/openab-acp-session'
import type { KnownTool } from '@/lib/claude-code-preview/unattended-permission'

export async function ownLoopResult(
  scope: { sessionId: string; teamId: string; userId: string; turnKey: string; alarm: string },
  request: OpenAbPermissionRequest,
  knownTool: KnownTool | undefined,
  tool: string | null,
  input: unknown,
  codex: boolean,
) {
  if (tool !== 'loop_report' && tool !== 'loop_resolve') return false
  if (!request.sessionId || !unambiguousOnce(request, codex ? 'allow_once' : 'allow-once'))
    return false
  if (knownTool && ('parentToolUseId' in knownTool || 'subagent' in knownTool)) return false
  if (codex) {
    if (
      !request.mcpApproval ||
      knownTool?.mcpToolId !== 'mcp__nuphos-tools__' + tool ||
      knownTool.mcpToolName !== tool
    )
      return false
  } else if (!identified({ request, knownTool }, tool)) {
    // Claude may ask under the dispatcher's name, while the tool log already names the inner call.
    if (
      !identified({ request }, DISPATCH_TOOL) ||
      knownTool?.mcpToolName !== tool ||
      !isDeepStrictEqual(knownTool.input, input) ||
      !isDeepStrictEqual(request.toolCall.rawInput, { tool, arguments: input })
    )
      return false
  }
  const parsed = (tool === 'loop_report' ? reportSchema : resolveSchema).safeParse(input)

  if (
    !parsed.success ||
    !ObjectId.isValid(parsed.data.loopId) ||
    ('outcome' in parsed.data && parsed.data.outcome === 'cancelled')
  )
    return false
  const { turnKey, alarm, ...owner } = scope
  const conversation = await agentConversations().findOne({
    ...owner,
    'claudeCodePreview.openabSessionId': request.sessionId,
    'claudeCodePreviewContext.activeTurnOrigin': 'trigger',
    'claudeCodePreviewContext.activeTurnKey': turnKey,
    'participantIds.0': { $exists: false },
    public: { $ne: true },
    generalAccess: 'none',
    archivedAt: { $exists: false },
  })

  if (
    !conversation ||
    !internal(conversation, owner.teamId, await externalLinks([owner.sessionId]))
  )
    return false
  const reminder = await reminders().findOne({
    ...owner,
    _id: new ObjectId(alarm),
    kind: 'alarm',
    createdBy: 'conversation',
    askedByOthers: { $ne: true },
    skippedByGate: { $ne: true },
    status: 'delivered',
    dedupeKey: { $regex: '^loop-' },
  })

  if (!reminder) return false
  const loop = await loops().findOne({
    ...owner,
    _id: new ObjectId(parsed.data.loopId),
    status: 'active',
    requestedBy: owner.userId,
  })

  return !!loop && (loop.reminderId === alarm || loop.wakes.at(-1)?.reminderId === alarm)
}
