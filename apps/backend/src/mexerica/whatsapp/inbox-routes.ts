import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { parseCursor } from './inbox'
import { CURSOR_PATTERN } from './inbox-docs'

import type { ContactPictures } from './contact-pictures'
import type { Inbox } from './inbox'
import type { ReplyList } from './reply-list'
import type { Owned } from './route-guards'
import type { AuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

export type InboxRoutesStore = Pick<
  Inbox,
  'contacts' | 'contact' | 'messages' | 'update' | 'forget' | 'wipe'
>

const page = z.object({
  cursor: z.string().regex(CURSOR_PATTERN).optional(),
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
    replyList?: ReplyList
    pictures?: ContactPictures
  },
): void {
  const inbox = () => {
    if (!deps.inbox) throw new AppError(404, 'not_found', 'Not found')

    return deps.inbox
  }
  const base = '/:teamId/bots/:botId'
  const replyList = () => {
    if (!deps.replyList) throw new AppError(404, 'not_found', 'Not found')

    return deps.replyList
  }

  app.get(`${base}/contacts`, zv('query', page), async (c) => {
    const { botId } = await deps.owned(c)

    return c.json(await inbox().contacts(botId, parseCursor(c.req.valid('query').cursor)))
  })

  // A contact's profile picture for the owner's screens; the bot's tools never see it.
  app.get(`${base}/contacts/:contactId/picture`, async (c) => {
    const { botId } = await deps.owned(c)
    const image = deps.pictures && (await deps.pictures(botId, c.req.param('contactId')))

    if (image === undefined) throw missing()
    c.header('Cache-Control', 'no-store')

    return c.json({ image })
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
    const contactId = c.req.param('contactId')

    // The number's list changes first; a reply also needs the inbox mark, written after it.
    if (body.marked === false) await replyList().remove(botId, contactId)
    if (body.marked) {
      const found = await inbox().contact(botId, contactId)

      if (!found) throw missing()
      await replyList().add(botId, found.id)
    }
    const contact = await inbox().update(botId, contactId, body)

    if (!contact) throw missing()

    return c.json(contact)
  })

  // Deletes it here only: the phone and WhatsApp keep their copy.
  app.delete(`${base}/contacts/:contactId`, async (c) => {
    const { botId } = await deps.owned(c)

    const contactId = c.req.param('contactId')

    await replyList().remove(botId, contactId)
    if (!(await inbox().forget(botId, contactId))) throw missing()

    return c.json({ deleted: true })
  })

  app.delete(`${base}/inbox`, async (c) => {
    const { botId } = await deps.owned(c)

    await replyList().clear(botId)
    await inbox().wipe(botId)

    return c.json({ deleted: true })
  })
}
