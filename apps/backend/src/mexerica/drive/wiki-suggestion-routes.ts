import { bodyLimit } from 'hono/body-limit'

import { failed, json } from '../bot-storage/http'

import { decideSuggestion, listSuggestions, submitSuggestion } from './wiki-suggestions'

import type { Actor } from './access'
import type { BotStorageContext } from '../bot-storage/files'
import type { AuthVariables } from '@/lib/identity/request-variables'
import type { Context, Hono } from 'hono'

type Env = { Variables: AuthVariables }

export function registerWikiSuggestions(
  app: Hono<Env>,
  base: string,
  enter: (c: Context<Env>) => Promise<{ actor: Actor; ctx: BotStorageContext }>,
) {
  const path = `${base}/wiki-suggestions`
  const bounded = bodyLimit({ maxSize: 8192 })

  app.get(path, async (c) => {
    const { actor } = await enter(c)

    return c.json(await listSuggestions(actor))
  })
  app.post(path, bounded, async (c) => {
    const { actor } = await enter(c)

    return c.json(await submitSuggestion(actor, await json(c)))
  })
  app.post(`${path}/:id`, bounded, async (c) => {
    const { actor, ctx } = await enter(c)

    return c.json(
      await decideSuggestion(ctx, actor, c.req.param('id') ?? '', await json(c)).catch(failed),
    )
  })
}
