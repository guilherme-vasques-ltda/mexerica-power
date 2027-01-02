import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { getCookie, setCookie } from 'hono/cookie'

import { config } from '@/config'
import { logEvent } from '@/lib/observability'

import { callerOverLimit } from '../external-mcp/limits'
import { pageHeaders, pageLanguage } from '../external-mcp/pages'

import { admit, enter, invitation } from './access'
import { auditGuest, messageView } from './audit'
import { guestMessageSchema, MAX_FORM_BYTES } from './contract'
import { canSend, sendMessage } from './quota'
import {
  entryPage,
  filePage,
  folderUrl,
  listPage,
  messagesPage,
  messagesUrl,
  notice,
} from './render'
import { DAY_MS, events, scopeOf, versions } from './store'
import { versionKey } from './version'

import type { Share } from './store'
import type { Context } from 'hono'

export const GUEST_COOKIE = '__Secure-mexerica-guest'
const gone = (c: Context) => c.html(notice(pageLanguage(c), 'gone'), 404)
const limited = (c: Context) => c.html(notice(pageLanguage(c), 'rate'), 429)
const cookieOf = (c: Context) => getCookie(c, GUEST_COOKIE)
const limitForm = bodyLimit({ maxSize: MAX_FORM_BYTES, onError: gone })

const fromHere = (c: Context) =>
  c.req.header('Sec-Fetch-Site') === 'same-origin' &&
  c.req.header('Content-Type')?.split(';')[0]?.trim().toLowerCase() ===
    'application/x-www-form-urlencoded'

function route(method: 'read' | 'post', run: (c: Context) => Promise<Response>) {
  return async (c: Context) => {
    try {
      if (await callerOverLimit(c, `guest-folder-${method}`, method === 'read' ? 120 : 10, 60))
        return limited(c)

      return await run(c)
    } catch {
      logEvent('error', 'guest_folder.request_unavailable')

      return c.html(notice(pageLanguage(c), 'offline'), 503)
    }
  }
}

async function denied(c: Context, share: Share) {
  await auditGuest(share, 'denied')

  return gone(c)
}

function readingPage(c: Context, html: string) {
  c.header('Refresh', '30')

  return c.html(html)
}

export function createGuestFolderPages() {
  const app = new Hono()

  app.use('*', async (c, next) => {
    pageHeaders(c)
    c.header('X-Robots-Tag', 'noindex, nofollow')
    c.header('X-Content-Type-Options', 'nosniff')
    if (!config.mexericaGuestFolders) return gone(c)
    if (c.req.method !== 'GET' && (c.req.method !== 'POST' || !fromHere(c))) return gone(c)

    await next()
    if (c.res.status === 404) c.res = gone(c)
  })

  app.get(
    '/:id/enter/:token',
    route('read', async (c) => {
      const { id = '', token = '' } = c.req.param()
      const share = await invitation(id, token)

      if (!share) return gone(c)
      const html = entryPage(pageLanguage(c), share)

      return (await invitation(id, token)) ? c.html(html) : gone(c)
    }),
  )

  app.post(
    '/:id/enter/:token',
    limitForm,
    route('post', async (c) => {
      const { id = '', token = '' } = c.req.param()
      const share = await invitation(id, token)

      if (!share) return gone(c)
      const value = await enter(share)

      if (!value) return gone(c)
      setCookie(c, GUEST_COOKIE, value, {
        httpOnly: true,
        secure: true,
        sameSite: 'Lax',
        path: folderUrl(id),
        maxAge: (90 * DAY_MS) / 1000,
      })

      return c.redirect(folderUrl(id), 303)
    }),
  )

  app.get(
    '/:id',
    route('read', async (c) => {
      const id = c.req.param('id') ?? ''
      const cookie = cookieOf(c)
      const share = await admit(id, cookie)

      if (!share) return gone(c)
      const version = await versions().findOne(scopeOf(share), { projection: { 'files.patch': 0 } })
      const html = listPage(pageLanguage(c), share, version, c.req.query('updated') === '1')

      if (!(await auditGuest(share, 'list'))) return gone(c)
      const current = await admit(id, cookie)

      if (
        !current ||
        (share.rights.content && !current.rights.content) ||
        (share.rights.comment && !current.rights.comment)
      )
        return gone(c)

      return readingPage(c, html)
    }),
  )

  app.get(
    '/:id/files/:index',
    route('read', async (c) => {
      const { id = '', index = '' } = c.req.param()
      const cookie = cookieOf(c)
      const share = await admit(id, cookie)

      if (!share) return gone(c)
      if (!share.rights.content) return denied(c, share)
      if (!/^(?:0|[1-9]\d{0,2})$/u.test(index)) return gone(c)
      const requested = c.req.query('v')
      const version = await versions().findOne(scopeOf(share))
      const updated = () => c.redirect(`${folderUrl(id)}?updated=1`, 303)

      if (!version && !requested) return gone(c)
      if (!version || versionKey(version) !== requested) return updated()
      const file = version.files[Number(index)]

      if (!file) return gone(c)
      const html = filePage(pageLanguage(c), share, file)

      if (!(await auditGuest(share, 'file', file.path))) return gone(c)
      const latest = await versions().findOne(scopeOf(share), {
        projection: { revision: 1, publishedAt: 1 },
      })
      const current = await admit(id, cookie)

      if (!current?.rights.content) return gone(c)

      return latest && versionKey(latest) === requested ? readingPage(c, html) : updated()
    }),
  )

  app.get(
    '/:id/messages',
    route('read', async (c) => {
      const id = c.req.param('id') ?? ''
      const cookie = cookieOf(c)
      const share = await admit(id, cookie)

      if (!share) return gone(c)
      if (!share.rights.comment) return denied(c, share)
      const messages = await events()
        .find({
          ...scopeOf(share),
          shareId: id,
          by: 'guest',
          action: { $in: ['comment', 'request'] },
          purgeAt: { $gt: new Date() },
        })
        .sort({ lastAt: -1 })
        .toArray()
      const html = messagesPage(
        pageLanguage(c),
        share,
        messages.map(messageView).filter((message) => message !== null),
      )

      if (!(await auditGuest(share, 'list', 'messages'))) return gone(c)
      const current = await admit(id, cookie)

      if (current?.rights.comment !== true || (share.rights.request && !current.rights.request))
        return gone(c)

      return c.html(html)
    }),
  )

  app.post(
    '/:id/messages',
    limitForm,
    route('post', async (c) => {
      const id = c.req.param('id') ?? ''
      const cookie = cookieOf(c)
      const share = await admit(id, cookie)

      if (!share || !cookie) return gone(c)
      if (!share.rights.comment) return denied(c, share)
      const body = await c.req.text()

      if (Buffer.byteLength(body) > MAX_FORM_BYTES) return gone(c)
      const form = new URLSearchParams(body)
      const fields = Object.fromEntries(form)
      const input = guestMessageSchema.safeParse(fields)

      if (form.size !== Object.keys(fields).length || !input.success) return gone(c)
      if (!canSend(share, input.data.kind)) return denied(c, share)
      const result = await sendMessage(share, cookie, input.data)

      if (result === 'sent') return c.redirect(messagesUrl(id), 303)
      if (result === 'denied') return denied(c, share)
      if (result === 'gone') return gone(c)

      return c.html(notice(pageLanguage(c), result), 429)
    }),
  )

  return app
}
