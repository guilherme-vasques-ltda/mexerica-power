// MEP-2726: only a signed-in owner may ask their own connected Desktop about the latest round.
import { z } from 'zod'

import { agent } from './router'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import { getReadableConversation } from '@/lib/agent/db'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { getActiveAgentRunForSession } from '@/lib/agent/run-store'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { readLocalFile } from '@/lib/claude-code-preview/runtime-file'
import { AppError } from '@/lib/errors'
import { fromSignedInApp } from '@/mexerica/owner-typed'
import { canSeeProject } from '@/mexerica/projects/access'
import { mongoProjectStore } from '@/mexerica/projects/store'

const base = z.object({ teamId: z.string().min(1), runtimeId: z.string().min(1).max(240) })
const body = z.discriminatedUnion('action', [
  base.extend({ action: z.literal('historyPreview') }).strict(),
  base
    .extend({
      action: z.literal('historyCopy'),
      ticket: z.string().uuid(),
      rels: z.array(z.string().min(1).max(1024)).min(1).max(100),
    })
    .strict(),
  base
    .extend({
      action: z.literal('historyRestore'),
      ticket: z.string().uuid(),
      rels: z.array(z.string().min(1).max(1024)).min(1).max(100),
    })
    .strict(),
])

agent.post('/conversations/:sessionId/file-history', async (c) => {
  const userId = c.get('userId')
  const sessionId = c.req.param('sessionId')
  const refused = () =>
    new AppError(403, 'history_denied', 'File history is not available for this conversation.')

  if (!fromSignedInApp(c)) throw refused()
  const input = body.parse(await c.req.json())
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, input.teamId))
  const conversation = await getReadableConversation(sessionId, userId, teamId)
  const machine = parseLocalRuntimeId(input.runtimeId)

  if (
    !conversation ||
    !teamId ||
    teamId !== input.teamId ||
    conversation.teamId !== teamId ||
    conversation.userId !== userId ||
    conversation.runtimeId !== input.runtimeId ||
    machine?.userId !== userId
  )
    throw refused()
  if (conversation.mexericaProjectId) {
    const project = await mongoProjectStore.get(teamId, conversation.mexericaProjectId)

    if (!project || !canSeeProject(project, userId)) throw refused()
  }
  const runtime = await requireRuntimeInstance(teamId, input.runtimeId, userId)

  if (runtime.kind !== 'local') throw refused()
  if (input.action !== 'historyPreview' && (await getActiveAgentRunForSession(userId, sessionId)))
    throw new AppError(409, 'history_busy', 'Wait for this conversation to finish.')
  const payload = JSON.stringify({ ...input, userId, teamId, sessionId })

  if (payload.length > 16000) throw new AppError(413, 'history_limit', 'Choose fewer files.')
  const raw = await readLocalFile(teamId, userId, input.runtimeId, payload, 30000)

  if (raw.length > 1000000) throw refused()
  const result = JSON.parse(raw) as Record<string, unknown> | null

  if (
    !result ||
    (input.action === 'historyPreview'
      ? !Array.isArray(result.restorable) ||
        !Array.isArray(result.skipped) ||
        !Array.isArray(result.turns)
      : input.action === 'historyCopy'
        ? result.ok !== true ||
          typeof result.archive !== 'string' ||
          !/^Mexerica-[a-f0-9-]{36}\.zip$/.test(result.archive)
        : typeof result.ok !== 'boolean')
  )
    throw new AppError(409, 'history_changed', 'Open the file history again.')

  return c.json(result)
})
