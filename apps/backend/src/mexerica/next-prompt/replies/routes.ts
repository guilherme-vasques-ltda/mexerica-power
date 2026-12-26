// `/mexerica-reply-suggestions` (MEP-1770): the person's own switch and the suggestions for the Bot
// message their app shows. An older server answers 404 and the apps show neither.
import { Hono } from 'hono'
import { z } from 'zod'

import { isActiveTeamMember } from '@/lib/agent/devices/team-membership'
import { AppError } from '@/lib/errors'

import { replyCatalog } from './models'
import { preferencesSchema, validInstructions } from './preferences'
import { suggestReplies } from './service'
import { readPreferences, replySuggestionsOn, savePreferences, setReplySuggestions } from './store'

import type { MiddlewareHandler } from 'hono'

/** What the server's sign-in check says about the caller; the last three name how they came in. */
type Env = {
  Variables: { userId: string; sessionId?: string; agentRun?: unknown; cliToken?: unknown }
}

const switchBody = z.object({ enabled: z.boolean() }).strict()
const preferenceBody = z.strictObject({
  teamId: z.string().regex(/^[0-9a-f]{24}$/u),
  preferences: preferencesSchema,
})
const askBody = z
  .object({ channelId: z.string().min(1).max(200), messageId: z.string().min(1).max(200) })
  .strict()

const live = {
  read: replySuggestionsOn,
  save: setReplySuggestions,
  catalog: replyCatalog,
  suggest: suggestReplies,
}

const invalid = () => new AppError(400, 'invalid_request', 'Invalid reply suggestions request.')

/** `signedIn` is the server's own sign-in check, handed in where the routes are mounted. */
export function createReplySuggestionRoutes<E extends Env>(
  signedIn: MiddlewareHandler<E>,
  deps: typeof live = live,
) {
  const app = new Hono<E>()

  app.use('*', signedIn)
  // Only the person: a Bot may hold any other token of theirs, and this spends their AI.
  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'private, no-store')
    if (!c.get('sessionId') || c.get('agentRun') || c.get('cliToken'))
      throw new AppError(404, 'not_found', 'Not found')
    await next()
  })
  app.get('/', async (c) => {
    const userId = c.get('userId')
    const teamId = c.req.query('teamId')

    const enabled = await deps.read(userId)

    if (!teamId) return c.json({ version: 1, enabled })
    if (!(await isActiveTeamMember(userId, teamId)))
      throw new AppError(404, 'not_found', 'Not found')
    const [catalog, settings] = await Promise.all([
      deps.catalog(teamId, userId),
      readPreferences(userId, teamId),
    ])

    return c.json({ version: 1, enabled, ...catalog, ...settings })
  })
  app.put('/', async (c) => {
    const parsed = z
      .union([switchBody, preferenceBody])
      .safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()
    const userId = c.get('userId')

    if ('enabled' in parsed.data) {
      if (!(await deps.save(userId, parsed.data.enabled)))
        throw new AppError(404, 'not_found', 'Not found')

      return c.json({ version: 1, enabled: parsed.data.enabled })
    }
    const { teamId, preferences } = parsed.data

    if (!(await isActiveTeamMember(userId, teamId)))
      throw new AppError(404, 'not_found', 'Not found')
    if (!validInstructions(preferences.prompt))
      throw new AppError(
        400,
        'invalid_reply_instructions',
        'Remove passwords, keys and email addresses from your instructions.',
      )
    const catalog = await deps.catalog(teamId, userId)
    const pick = preferences.selection

    const unavailable =
      pick && !catalog.models.some((m) => m.runtimeId === pick.runtimeId && m.model === pick.model)
    const saved = await savePreferences(userId, teamId, preferences, Boolean(unavailable))

    if (!saved) throw new AppError(404, 'not_found', 'Not found')

    return c.json({ version: 1, enabled: await deps.read(userId), ...catalog, ...saved })
  })
  app.post('/', async (c) => {
    const parsed = askBody.safeParse(await c.req.json().catch(() => null))

    if (!parsed.success) throw invalid()
    const { channelId, messageId } = parsed.data
    const suggestions = await deps.suggest({ userId: c.get('userId'), channelId, messageId })

    return c.json({ version: 1, messageId, suggestions })
  })

  return app
}
