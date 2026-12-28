import { bodyLimit } from 'hono/body-limit'

import { escapeHtml } from '@/lib/html'
import { browserFavicon } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'

import external from '../external-mcp/copy.json'
import { callerOverLimit } from '../external-mcp/limits'
import { pageHeaders, pageLanguage } from '../external-mcp/pages'

import copy from './public-copy.json'
import { guest } from './reviews'

import type { BotStorageContext } from '../bot-storage/files'
import type { Context, Hono } from 'hono'

export function registerGuestReview(app: Hono, ready: () => BotStorageContext | null) {
  const path = '/review/:token'
  const handle = async (c: Context) => {
    const lang = pageLanguage(c)
    const words = copy[lang]
    const page = (heading: string, body = '', status: 200 | 404 | 429 | 503 = 200) => {
      pageHeaders(c)
      c.header('X-Robots-Tag', 'noindex, nofollow')
      c.header('Referrer-Policy', 'no-referrer')

      return c.html(
        browserPage({
          lang,
          title: escapeHtml(heading),
          heading: escapeHtml(heading),
          body,
          favicon: browserFavicon,
        }),
        status,
      )
    }
    const ctx = ready()
    const post = c.req.method === 'POST'

    if (!ctx) return page(words.gone, '', 404)
    if (await callerOverLimit(c, post ? 'review-send' : 'review-read', post ? 10 : 40, 60))
      return page(external[lang].tooMany, '', 429)
    try {
      let text: string | undefined

      if (post) {
        if (!c.req.header('content-type')?.startsWith('application/x-www-form-urlencoded'))
          return page(words.gone, '', 404)
        text = new URLSearchParams(await c.req.text()).get('text')?.trim()
        if (!text || text.length > 2000) return page(words.offline, '', 503)
      }
      const rev = await guest(ctx, c.req.param('token') ?? '', text)

      if (post) return page(words.sent)

      return page(
        `${rev.title} · v${String(rev.version)}`,
        `<article dir="auto" style="white-space:pre-wrap;overflow-wrap:anywhere;text-align:start;max-height:50vh;overflow-y:auto">${escapeHtml(rev.content)}</article>
       <form method="post"><label for="text">${escapeHtml(words.adjust)}</label>
       <textarea dir="auto" required name="text" id="text" rows="4" maxlength="2000" style="width:100%;font:inherit"></textarea>
       <button class="btn" type="submit">${escapeHtml(words.send)}</button></form>`,
      )
    } catch (error) {
      if ((error as { status?: number }).status === 503) return page(words.offline, '', 503)

      return page(words.gone, '', 404)
    }
  }

  app.get(path, handle)
  app.post(path, bodyLimit({ maxSize: 24 * 1024 }), handle)
}
