import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { parseCursor } from './inbox'

import type { Inbox } from './inbox'
import type { Owned } from './route-guards'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export type InboxRoutesStore = Pick<
  Inbox,
  'contacts' | 'contact' | 'messages' | 'update' | 'forget' | 'wipe'
>

const page = z.object({
  cursor: z
    .string()
    .regex(/^\d{1,15}\.[a-f0-9]{24}$/)
    .optional(),
})
const contactPatch = z
  .object({ marked: z.boolean().optional(), read: z.literal(true).optional() })
  .strict()
  .refine((body) => body.marked !== undefined || body.read !== undefined, 'Nothing to change')

const missing = () => new AppError(404, 'not_found', 'Conversation not found')

/**
 * The bot's WhatsApp inbox, for its owner in the app: who wrote, what arrived, which contacts are
 * marked (only those may wake the bot), and deleting one conversation or all of them. Messages
 * from WhatsApp are outside content: shown, never run. Called after the shared gates.
 */
export function addInboxRoutes(
  app: Hono<{ Variables: AuthVariables }>,
  deps: {
    inbox?: InboxRoutesStore
    owned: Owned
    policyChanged?: (botId: string) => Promise<unknown>
  },
): void {
  const inbox = () => {
    if (!deps.inbox) throw new AppError(404, 'not_found', 'Not found')

    return deps.inbox
  }
  const base = '/:teamId/bots/:botId'

  app.get(`${base}/contacts`, zv('query', page), async (c) => {
    const { botId } = await deps.owned(c)

    return c.json(await inbox().contacts(botId, parseCursor(c.req.valid('query').cursor)))
  })

  app.get(`${base}/contacts/:contactId/messages`, zv('query', page), async (c) => {
    const { botId } = await deps.owned(c)
    const contactId = c.req.param('contactId')
    const page = await inbox().messages(botId, contactId, parseCursor(c.req.valid('query').cursor))

    if (!page) throw missing()

    return c.json({ contact: await inbox().contact(botId, contactId), ...page })
  })

  app.patch(`${base}/contacts/:contactId`, zv('json', contactPatch), async (c) => {
    const { botId } = await deps.owned(c)
    const body = c.req.valid('json')
    const contact = await inbox().update(botId, c.req.param('contactId'), body)

    if (!contact) throw missing()
    // A reply about to leave reads this again last: unmarking stops it.
    if (body.marked !== undefined) await deps.policyChanged?.(botId)

    return c.json(contact)
  })

  // Deletes it here only: the phone and WhatsApp keep their copy.
  app.delete(`${base}/contacts/:contactId`, async (c) => {
    const { botId } = await deps.owned(c)

    if (!(await inbox().forget(botId, c.req.param('contactId')))) throw missing()
    await deps.policyChanged?.(botId)

    return c.json({ deleted: true })
  })

  app.delete(`${base}/inbox`, async (c) => {
    const { botId } = await deps.owned(c)

    await inbox().wipe(botId)
    await deps.policyChanged?.(botId)

    return c.json({ deleted: true })
  })
}
