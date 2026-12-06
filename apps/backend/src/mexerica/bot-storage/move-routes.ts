import { owner } from './connection-routes'
import { failed } from './http'
import { cancelMove, confirmMove, listMoves, moveProgress, publicMove, startMove } from './moves'

import type { MexericaBotStorageSettings } from '@/config/mexerica-bot-storage'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

/**
 * Moving the person's files in a team to where their new files go now, its progress, the yes
 * that removes the old copies, and stopping it. The person's alone, like the bucket keys.
 */
export function registerMoveRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  ready: () => MexericaBotStorageSettings,
) {
  const base = '/teams/:teamId/mexerica-storage/moves'

  app.get(base, async (c) => {
    ready()

    return c.json({ moves: await listMoves(await owner(c)) })
  })

  app.post(base, async (c) => {
    const settings = ready()
    const move = await startMove(settings, await owner(c)).catch(failed)

    return c.json({ move: await publicMove(move) }, 201)
  })

  app.get(`${base}/:moveId`, async (c) => {
    ready()

    return c.json({ move: await moveProgress(await owner(c), c.req.param('moveId')).catch(failed) })
  })

  app.post(`${base}/:moveId/confirm`, async (c) => {
    ready()
    const move = await confirmMove(await owner(c), c.req.param('moveId')).catch(failed)

    return c.json({ move: await publicMove(move) })
  })

  app.post(`${base}/:moveId/cancel`, async (c) => {
    ready()
    const move = await cancelMove(await owner(c), c.req.param('moveId')).catch(failed)

    return c.json({ move: await publicMove(move) })
  })
}
