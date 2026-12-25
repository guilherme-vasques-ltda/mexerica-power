import { Hono } from 'hono'

import { routePathForMount } from '@/lib/api/registry'
import { AppError } from '@/lib/errors'
import { isAgentCaller } from '@/mexerica/berga/guard'
import {
  botTopicOperations,
  createTopicSchema,
  setTopicModelSchema,
  topicCapabilities,
} from '@/mexerica/bot-topics/contract'
import { setBotTopicModel } from '@/mexerica/bot-topics/repick'
import { createBotTopic, getBotTopicRoot, listBotTopics } from '@/mexerica/bot-topics/store'
import { ENGINE } from '@/mexerica/engine/report'

import { normalizeOptionalTeamId, readTeamIdCandidate, resolveVerifiedTeamId } from './team-scope'

import type { AuthVariables } from '@/middleware/auth'

export function createBotTopicRoutes() {
  const routes = new Hono<{ Variables: AuthVariables }>()
  const [list, create, setModel] = botTopicOperations

  routes.get(routePathForMount(list, '/agent'), async (c) => {
    const candidate = normalizeOptionalTeamId(c.req.query('teamId'))
    const teamId = await resolveVerifiedTeamId(c, candidate)
    const userId = c.get('userId')
    const bot =
      candidate && teamId && !isAgentCaller(c)
        ? await getBotTopicRoot(c.req.param('sessionId') ?? '', { teamId, userId })
        : null

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
    c.header('Cache-Control', 'private, no-store')

    return c.json({
      ...(bot.agentRuntime === ENGINE && bot.runtimeId
        ? {
            capabilities: [...topicCapabilities, 'native_model'] as const,
            nativeRuntimeId: bot.runtimeId,
          }
        : { capabilities: topicCapabilities }),
      topics: await listBotTopics(bot.sessionId, { teamId: bot.teamId, userId }),
    })
  })

  routes.post(routePathForMount(create, '/agent'), async (c) => {
    const body = createTopicSchema.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid topic request')
    const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))
    const bot =
      teamId && !isAgentCaller(c)
        ? await getBotTopicRoot(c.req.param('sessionId') ?? '', {
            teamId,
            userId: c.get('userId'),
          })
        : null

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
    c.header('Cache-Control', 'private, no-store')

    return c.json(
      await createBotTopic(bot, { ...body.data, locale: c.req.header('X-Atlas-Locale') }),
      create.successStatus,
    )
  })

  routes.patch(routePathForMount(setModel, '/agent'), async (c) => {
    const body = setTopicModelSchema.safeParse(await c.req.json().catch(() => null))

    if (!body.success) throw new AppError(400, 'invalid_request', 'Invalid topic request')
    const teamId = await resolveVerifiedTeamId(c, readTeamIdCandidate(c, body.data.teamId))
    const bot =
      teamId && !isAgentCaller(c)
        ? await getBotTopicRoot(c.req.param('sessionId') ?? '', {
            teamId,
            userId: c.get('userId'),
          })
        : null

    if (!bot) throw new AppError(404, 'not_found', 'Bot not found')
    c.header('Cache-Control', 'private, no-store')

    return c.json(await setBotTopicModel(bot, c.req.param('topicId') ?? '', body.data.model))
  })

  return routes
}
