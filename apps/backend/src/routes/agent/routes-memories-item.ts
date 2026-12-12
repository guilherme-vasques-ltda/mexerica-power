// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { z } from 'zod'

import {
  deleteMemoryWire,
  getMemoryWire,
  resolveRecordsProvider,
} from '@/lib/agent/memory-slots/records-wire'
import { AppError } from '@/lib/errors'

import { agent } from './router'
import { memoryViewer, readMemoryScope } from './routes-memories'
import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

const recallSelection = z.object({ mode: z.enum(['off', 'profile', 'relevant']) }).strict()

agent.put('/memories/:memoryId/recall', async (c) => {
  if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
    throw new AppError(403, 'forbidden', 'Sign in to choose personal task context')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))

  if (!teamId || c.req.query('scope') !== 'personal')
    throw new AppError(403, 'forbidden', 'Select your own personal memory in this team')
  const body = recallSelection.safeParse(await c.req.json().catch(() => null))

  if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid recall mode')
  const { mode } = body.data
  const resolved = resolveRecordsProvider()

  if (resolved?.providerId !== 'native' || !resolved.provider.records?.setPersonalRecall)
    throw new AppError(503, 'memory_unavailable', 'Personal recall unavailable')
  const result = await resolved.provider.records.setPersonalRecall({
    userId: c.get('userId'),
    teamId,
    memoryId: c.req.param('memoryId'),
    mode,
  })

  if (result === 'missing') throw new AppError(404, 'not_found', 'Memory not found')
  if (result === 'invalid')
    throw new AppError(400, 'invalid_request', 'This memory is not eligible for this recall mode')
  if (result === 'full')
    throw new AppError(409, 'memory_profile_full', 'You can pin up to six personal facts')

  return c.json({ ok: true, recallMode: mode })
})

agent.get('/memories/:memoryId', async (c) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const scope = readMemoryScope(c)
  const result = await getMemoryWire(memoryViewer(userId, teamId, scope), c.req.param('memoryId'))

  // Null = no usable provider — an ops problem, never "the memory is gone".
  if (!result) throw new AppError(503, 'memory_unavailable', 'Memory provider unavailable')
  if (!result.item) throw new AppError(404, 'not_found', 'Memory not found')

  return c.json(result.item)
})

agent.delete('/memories/:memoryId', async (c) => {
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const scope = readMemoryScope(c)
  // Optional human-stated removal reason (sanitized + capped inside the
  // provider's store — forwarded verbatim through the SPI, single-redaction)
  // — shown in the Removed view and echoed by the non-resurrection gate.
  // Read from the JSON body only: free-form text in a query param would
  // leak into access logs, proxies, and tunnel logs.
  let reason: string | undefined

  try {
    const body = await c.req.json()

    if (typeof body.reason === 'string' && body.reason.trim()) reason = body.reason.trim()
  } catch {
    // no body — reason simply absent
  }
  const deleted = await deleteMemoryWire(
    memoryViewer(userId, teamId, scope),
    c.req.param('memoryId'),
    reason,
  )

  if (!deleted) throw new AppError(503, 'memory_unavailable', 'Memory provider unavailable')
  // supported:false (no delete capability) and a miss both read as 404 — the
  // affordance shouldn't exist client-side either way.
  if (!deleted.ok) throw new AppError(404, 'not_found', 'Memory not found')

  return c.json({ ok: true, provider: deleted.provider })
})

// Conversation history endpoints
