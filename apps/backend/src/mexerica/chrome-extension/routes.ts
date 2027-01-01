// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'

import { isBarDestination } from '../../../../../packages/skyberga/src/bar.ts'

import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { zv } from '@/lib/validate'
import { holdStream } from '@/mexerica/calm-shutdown/streams'
import * as authMiddleware from '@/middleware/auth'

import { countDown } from './countdown'
import { pausedSince, pressChromeStop, sessionEnded } from './hold'
import { chromeLinks } from './links'
import { callResultSchema, registerLinkSchema } from './protocol'
import { saveContinue, saveEnd, savePause } from './stop-store'

import type { PanelStream } from './links'
import type { AuthVariables } from '@/middleware/auth'

const HEARTBEAT_MS = 20_000
const MAX_RESULT_BYTES = 5 * 1024 * 1024

const linkIdParam = z.object({ linkId: z.guid() })
const resultParams = z.object({ linkId: z.guid(), callId: z.guid() })
const teamIdSchema = z.string().regex(/^[0-9a-f]{24}$/i)
const listQuery = z.object({ teamId: teamIdSchema.optional() })
const holdSchema = z
  .object({
    conversationId: z.string().trim().min(1).max(128),
    state: z.enum(['paused', 'running', 'ended']),
    /** One per session of the app: its pauses, its Continue and its end all name it. */
    pauseId: z.guid(),
  })
  .strict()

const sendsSchema = z
  .object({
    what: z.enum(['form', 'message', 'other']),
    to: z.string().trim().max(253),
  })
  .strict()

const SHORT_WAIT_MS = 15_000
const waitSchema = z.object({
  waitMs: z.coerce.number().int().min(1000).max(45_000).optional(),
})

const requireAuth: typeof authMiddleware.requireAuth = (c, next) =>
  authMiddleware.requireAuth(c, next)

/**
 * Counts the presses of Pause and Continue in a session, so that a Continue that was slow on its way
 * never lifts a newer pause. In the address, since an older server refuses a body it does not know.
 */
const holdQuery = z.object({ turn: z.coerce.number().int().positive().optional() })

export function createChromeExtensionRoutes(
  stops = { saveContinue, saveEnd, savePause },
  count = countDown,
) {
  const routes = new Hono<{ Variables: AuthVariables }>()

  routes.use('*', requireAuth)

  routes.get('/links', zv('query', listQuery), async (c) => {
    const { teamId } = c.req.valid('query')

    return c.json({ links: await chromeLinks().list(c.get('userId'), teamId) })
  })

  routes.post('/links', zv('json', registerLinkSchema), async (c) => {
    const userId = c.get('userId')
    const input = c.req.valid('json')
    const membership = await getTeamMembership(userId, input.teamId)

    if (!membership) {
      throw new AppError(403, 'forbidden', 'You are not a member of this workspace')
    }
    try {
      const link = await chromeLinks().register(userId, input)

      return c.json({ link }, 201)
    } catch {
      throw new AppError(403, 'forbidden', 'Link id is already registered to another user')
    }
  })

  // The pause of Skyberga on the person's computer reaches the work in their Chrome through here.
  routes.put('/hold', zv('query', holdQuery), zv('json', holdSchema), async (c) => {
    // Only the person pauses and continues: never a Bot's turn or a command-line token.
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(403, 'forbidden', 'Only the person can pause this')
    const { state, pauseId, conversationId } = c.req.valid('json')
    const scope = { userId: c.get('userId'), conversationId }
    const { turn } = c.req.valid('query')

    if (state === 'running') {
      const late = async () => turn !== undefined && (await pausedSince(scope, pauseId, turn))

      if (await late()) return c.json({ state: 'paused' })
      await stops.saveContinue(scope, pauseId)
      if (await late()) {
        await stops.savePause(scope, pauseId)

        return c.json({ state: 'paused' })
      }
      await pressChromeStop(state, scope, pauseId)

      return c.json({ state })
    }
    // A renewal of the pause that lands after the end of its session changes nothing.
    if (state === 'paused' && (await sessionEnded(scope, pauseId)))
      return c.json({ state: 'ended', stopped: false })
    // Cut first: what is going on must not wait for the database.
    const [stopped] = await Promise.all(
      state === 'paused'
        ? [pressChromeStop(state, scope, pauseId, turn), stops.savePause(scope, pauseId)]
        : [pressChromeStop(state, scope, pauseId), stops.saveEnd(scope)],
    )

    return c.json({ state, stopped })
  })

  routes.get('/links/:linkId/events', zv('param', linkIdParam), (c) => {
    const userId = c.get('userId')
    const { linkId } = c.req.valid('param')
    const encoder = new TextEncoder()
    let heartbeat: ReturnType<typeof setInterval> | undefined
    let panel: PanelStream | null = null
    let release: (() => void) | undefined
    let closed = false
    let restarting = false
    const leave = () => {
      closed = true
      clearInterval(heartbeat)
      release?.()
      panel?.end(restarting)
    }

    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        const closeStream = () => {
          if (closed) return
          leave()
          try {
            controller.close()
          } catch {
            // Stream already closed by client abort.
          }
        }
        const write = (text: string) => {
          if (closed) return
          try {
            controller.enqueue(encoder.encode(text))
          } catch {
            closeStream()
          }
        }
        const open = async () => {
          panel = await chromeLinks().attach(userId, linkId, {
            send: (event) => write(`data: ${JSON.stringify(event)}\n\n`),
            close: closeStream,
          })
          if (!panel) {
            const message = 'Register the link before opening events.'

            write(`data: ${JSON.stringify({ type: 'error', code: 'not_found', message })}\n\n`)

            return closeStream()
          }
          // The person closed the panel while it was being attached.
          if (closed) return panel.end()
          release = holdStream(() => {
            restarting = true
            closeStream()
          })
          heartbeat = setInterval(() => {
            panel?.beat()
            write(': mexerica-heartbeat\n\n')
          }, HEARTBEAT_MS)
        }

        // The panel opens it again by itself.
        open().catch(closeStream)
      },
      cancel: leave,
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
    async (c) => {
      const { linkId, callId } = c.req.valid('param')
      const payload = c.req.valid('json')
      const resolved = await chromeLinks().settle(c.get('userId'), linkId, callId, payload)

      if (!resolved) {
        throw new AppError(404, 'not_found', 'Pending call not found or already settled')
      }

      return c.json({ ok: true })
    },
  )

  // The extension asks right before a click or a key that sends something.
  routes.post(
    '/links/:linkId/countdown/:callId',
    zv('param', resultParams),
    zv('json', sendsSchema),
    zv('query', waitSchema),
    async (c) => {
      const { linkId, callId } = c.req.valid('param')
      const { what, to } = c.req.valid('json')
      // An extension from before the question says nothing, and gives up sooner.
      const waitMs = c.req.valid('query').waitMs ?? SHORT_WAIT_MS
      const pending = () => chromeLinks().pending(c.get('userId'), linkId, callId)
      const call = await pending()
      const go =
        call !== null && (await count(call, { what, to: isBarDestination(to) ? to : null }, waitMs))

      // The call may have ended meanwhile, and then nobody waits for what it would send.
      return c.json({ go: go && (await pending()) !== null })
    },
  )

  routes.delete('/links/:linkId', zv('param', linkIdParam), async (c) => {
    const { linkId } = c.req.valid('param')
    const removed = await chromeLinks().unregister(c.get('userId'), linkId)

    return c.json({ ok: removed })
  })

  return routes
}
