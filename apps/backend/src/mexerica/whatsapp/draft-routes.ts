import { z } from 'zod'

import { zv } from '@/lib/validate'

import { MAX_REPLY_TEXT } from './reply-send'

import type { BotToolDeps } from './reply-send'
import type { Owned } from './route-guards'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Hono } from 'hono'

const params = z.object({ draftId: z.string().regex(/^[a-f0-9]{24}$/) })
const decision = z.object({ revision: z.number().int().positive() }).strict()
const send = decision.extend({
  text: z
    .string()
    .max(MAX_REPLY_TEXT)
    .refine((value) => Boolean(value.trim()))
    .optional(),
})

export function addDraftRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  owned: Owned,
  deps: BotToolDeps,
) {
  const base = '/:teamId/bots/:botId'
  const store = deps.drafts

  if (!store) return
  app.get(`${base}/contacts/:contactId/drafts`, async (c) =>
    c.json(await store.list(await owned(c), c.req.param('contactId'), deps)),
  )
  app.post(`${base}/drafts/:draftId/send`, zv('param', params), zv('json', send), async (c) => {
    const { revision, text } = c.req.valid('json')

    return c.json(
      await store.decide(
        await owned(c),
        c.req.valid('param').draftId,
        revision,
        deps,
        'send',
        text,
      ),
    )
  })
  app.post(`${base}/drafts/:draftId/review`, zv('param', params), zv('json', decision), async (c) =>
    c.json(
      await store.review(
        await owned(c),
        c.req.valid('param').draftId,
        c.req.valid('json').revision,
        deps,
      ),
    ),
  )
  app.post(
    `${base}/drafts/:draftId/discard`,
    zv('param', params),
    zv('json', decision),
    async (c) =>
      c.json(
        await store.decide(
          await owned(c),
          c.req.valid('param').draftId,
          c.req.valid('json').revision,
          deps,
          'discard',
        ),
      ),
  )
}
