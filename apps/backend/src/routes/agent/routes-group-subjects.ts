// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { z } from 'zod'

import { config } from '@/config'
import { getReadableConversation } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { getNuphosUserById } from '@/lib/identity/auth'
import { isAgentCaller } from '@/mexerica/berga/guard'
import { groupSubjectAccess } from '@/mexerica/group-subjects/access'
import {
  addSubjectMessage,
  createGroupSubject,
  groupSubjectExists,
  listGroupSubjects,
  listSubjectMessages,
} from '@/mexerica/group-subjects/store'

import { readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

type GroupContext = Context<{ Variables: AuthVariables }>
const unavailable = () => new AppError(404, 'not_found', 'Conversation not found')
const subjectId = z.uuid()
const newSubject = z.object({ id: subjectId, title: z.string().trim().min(1).max(100) })
const newMessage = z.object({ id: z.uuid(), text: z.string().trim().min(1).max(4000) })

async function readScope(c: GroupContext, write = false) {
  c.header('Cache-Control', 'private, no-store')
  if (!config.mexericaGroupSubjects || isAgentCaller(c)) throw unavailable()
  const userId = c.get('userId')
  const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c))
  const sessionId = c.req.param('sessionId')

  if (!teamId || !sessionId) throw unavailable()
  const group = await getReadableConversation(sessionId, userId, teamId)
  const access = groupSubjectAccess(group, userId)

  if (!access) throw unavailable()
  if (write && !access.canWrite)
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')

  return { scope: { teamId, sessionId }, userId, canWrite: access.canWrite }
}

async function subjectScope(c: GroupContext, write = false) {
  const root = await readScope(c, write)
  const subject = subjectId.safeParse(c.req.param('subjectId'))

  if (!subject.success) throw unavailable()
  const scope = { ...root.scope, subjectId: subject.data }

  if (!(await groupSubjectExists(scope))) throw unavailable()

  return { scope, userId: root.userId }
}

export function createGroupSubjectRoutes() {
  const routes = new Hono<{ Variables: AuthVariables }>()
  const topics = '/conversations/:sessionId/group-subjects'
  const posts = '/conversations/:sessionId/group-subjects/:subjectId/messages'

  routes.get(topics, async (c) => {
    const { scope, canWrite } = await readScope(c)

    return c.json({ subjects: await listGroupSubjects(scope), canWrite })
  })
  routes.post(topics, async (c) => {
    const { scope } = await readScope(c, true)
    const body = newSubject.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid topic')

    return c.json(await createGroupSubject(scope, body.data), 201)
  })
  routes.get(posts, async (c) => {
    const { scope } = await subjectScope(c)
    const before = c.req.query('before')

    if (before && before.length > 512) throw unavailable()

    return c.json(await listSubjectMessages(scope, before))
  })
  routes.post(posts, async (c) => {
    const { scope, userId } = await subjectScope(c, true)
    const body = newMessage.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid message')
    const user = await getNuphosUserById(userId)

    await addSubjectMessage(scope, {
      ...body.data,
      senderId: userId,
      name: user?.name || user?.username || '',
    })

    return c.json({ ok: true }, 201)
  })

  return routes
}
