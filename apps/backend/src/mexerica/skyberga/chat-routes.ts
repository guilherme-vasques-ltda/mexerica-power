// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { openSkybergaChat } from './chat'

import type { PlanningAi } from '../../../../../packages/skyberga/src/planning-ai.ts'
import type { SkybergaChat } from './chat-marker'
import type { SkybergaRouteEnv } from './wiring'
import type { Hono } from 'hono'

const body = z
  .object({
    deviceId: z.string().min(1).max(128),
    locale: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,35}$/u)
      .default('en-US'),
  })
  .strict()

/** Whether this is a computer of the person's own, never a Box or one shared with them. */
async function ownComputer(userId: string, deviceId: string) {
  const { getAgentDevice } = await import('@/lib/agent/devices/store')
  const device = await getAgentDevice(userId, deviceId)

  return device !== null && !device.box
}

async function agentPlanningAi(
  scope: SkybergaChat,
  sessionId: string,
): Promise<PlanningAi | undefined> {
  if (!config.mexericaSkyberga.planningAiChoice) return
  const row = await agentConversations().findOne(
    {
      sessionId,
      teamId: scope.teamId,
      userId: scope.userId,
      'skybergaChat.deviceId': scope.deviceId,
    },
    { projection: { 'claudeCodePreview.sessionConfig': 1 } },
  )
  const model = row?.claudeCodePreview?.sessionConfig?.find(
    ({ kind }) => kind === 'model',
  )?.currentValue

  return {
    source: 'agent',
    fallback: 'no_approved',
    ...(model && model !== 'default' && { label: model }),
  }
}

export function registerSkybergaChatRoutes(
  app: Hono<SkybergaRouteEnv>,
  on: () => boolean,
  open = openSkybergaChat,
  own = ownComputer,
  describePlanning = agentPlanningAi,
) {
  app.post('/skyberga/chat', async (c, next) => {
    if (!on()) return c.notFound()
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun') || c.get('conversationAgent'))
      return c.body(null, 403)

    return next()
  })
  app.post('/skyberga/chat', bodyLimit({ maxSize: 4096 }), zv('json', body), async (c) => {
    const { deviceId, locale } = c.req.valid('json')
    const userId = c.get('userId')

    if (!(await own(userId, deviceId)))
      throw new AppError(404, 'not_found', 'This computer is not connected to your account.')
    c.header('Cache-Control', 'no-store')
    const scope = { userId, teamId: c.get('teamId'), deviceId }
    const chat = await open(scope, locale)
    const planningAi = await describePlanning(scope, chat.conversationId)

    // `savedHelp`: this server knows the mark, so the app may pass it what a saved request has left.
    return c.json({
      ...chat,
      savedHelp: 1,
      ...(planningAi && { planningAi }),
    })
  })
}
