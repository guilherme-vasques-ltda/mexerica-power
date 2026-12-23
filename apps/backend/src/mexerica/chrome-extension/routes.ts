// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import * as authMiddleware from '@/middleware/auth'

import { holdChrome, releaseChrome } from './hold'
import {
  attachExtensionStream,
  listExtensionLinks,
  registerExtensionLink,
  resolveExtensionCallResult,
  touchExtensionLink,
  unregisterExtensionLink,
} from './hub'
import { callResultSchema, registerLinkSchema } from './protocol'

import type { AuthVariables } from '@/middleware/auth'

const HEARTBEAT_MS = 20_000
const MAX_RESULT_BYTES = 5 * 1024 * 1024

const linkIdParam = z.object({ linkId: z.string().uuid() })
const resultParams = z.object({ linkId: z.string().uuid(), callId: z.string().uuid() })
const teamIdSchema = z.string().regex(/^[0-9a-f]{24}$/i)
const listQuery = z.object({ teamId: teamIdSchema.optional() })
const holdSchema = z.object({ held: z.boolean() }).strict()

const requireAuth: typeof authMiddleware.requireAuth = (c, next) =>
  authMiddleware.requireAuth(c, next)

export function createChromeExtensionRoutes() {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.use('*', requireAuth)

  routes.get('/links', zv('query', listQuery), (c) => {
    const { teamId } = c.req.valid('query')

    return c.json({ links: listExtensionLinks(c.get('userId'), teamId) })
  })

  routes.post('/links', zv('json', registerLinkSchema), async (c) => {
    const userId = c.get('userId')
    const input = c.req.valid('json')
    const membership = await getTeamMembership(userId, input.teamId)

    if (!membership) {
      throw new AppError(403, 'forbidden', 'You are not a member of this workspace')
    }
    try {
      const link = registerExtensionLink(userId, input)

      return c.json({ link }, 201)
    } catch {
      throw new AppError(403, 'forbidden', 'Link id is already registered to another user')
    }
  })

  // The pause of Skyberga on the person's computer reaches the work in their Chrome through here.
  routes.put('/hold', zv('json', holdSchema), async (c) => {
    // Only the person pauses and continues: never a Bot's turn or a command-line token.
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(403, 'forbidden', 'Only the person can pause this')
    const userId = c.get('userId')
    const { held } = c.req.valid('json')

    if (!held) {
      releaseChrome(userId)

      return c.json({ held })
    }

    return c.json({ held, stopped: await holdChrome(userId) })
  })

  routes.get('/links/:linkId/events', zv('param', linkIdParam), (c) => {
    const userId = c.get('userId')
    const { linkId } = c.req.valid('param')
    const encoder = new TextEncoder()
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let detach: (() => void) | null = null
    let closed = false

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const closeStream = () => {
          if (closed) return
          closed = true
          if (heartbeat) clearInterval(heartbeat)
          detach?.()
          try {
            controller.close()
          } catch {
            // Stream already closed by client abort.
          }
        }

        detach = attachExtensionStream(userId, linkId, {
          send: (event) => {
            if (closed) return
            try {
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`))
            } catch {
              closeStream()
            }
          },
          close: closeStream,
        })

        if (!detach) {
          closed = true
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ type: 'error', code: 'not_found', message: 'Register the link before opening events.' })}\n\n`,
            ),
          )
          controller.close()

          return
        }

        heartbeat = setInterval(() => {
          if (closed) return
          touchExtensionLink(userId, linkId)
          try {
            controller.enqueue(encoder.encode(': mexerica-heartbeat\n\n'))
          } catch {
            closeStream()
          }
        }, HEARTBEAT_MS)
      },
      cancel() {
        closed = true
        if (heartbeat) clearInterval(heartbeat)
        detach?.()
      },
    })

    return new Response(body, {
      headers: {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache, no-transform',
        connection: 'keep-alive',
        'x-accel-buffering': 'no',
      },
    })
  })

  routes.post(
    '/links/:linkId/results/:callId',
    bodyLimit({
      maxSize: MAX_RESULT_BYTES,
      onError: () => {
        throw new AppError(413, 'payload_too_large', 'Browser result payload exceeds limit')
      },
    }),
    zv('param', resultParams),
    zv('json', callResultSchema),
    (c) => {
      const { linkId, callId } = c.req.valid('param')
      const payload = c.req.valid('json')
      const resolved = resolveExtensionCallResult(c.get('userId'), linkId, callId, payload)

      if (!resolved) {
        throw new AppError(404, 'not_found', 'Pending call not found or already settled')
      }

      return c.json({ ok: true })
    },
  )

  routes.delete('/links/:linkId', zv('param', linkIdParam), (c) => {
    const { linkId } = c.req.valid('param')
    const removed = unregisterExtensionLink(c.get('userId'), linkId)

    return c.json({ ok: removed })
  })

  return routes
}
