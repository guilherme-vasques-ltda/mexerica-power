import { createHash } from 'node:crypto'

import { Hono } from 'hono'

import { publicUrl } from '../bot-storage/ticket'

// The code comes after the #, which a browser never sends, so no server or log sees it. It leaves
// only in the form, for the page's own address.
const SCRIPT = `const [slug, ticket] = location.hash.slice(1).split('.')
history.replaceState(null, '', location.pathname)
if (/^[a-z0-9][a-z0-9-]{0,62}$/.test(slug) && ticket) {
  const form = document.createElement('form')
  form.method = 'post'
  form.action = 'https://' + slug + '.mexerica.page/_open'
  const field = document.createElement('input')
  field.type = 'hidden'
  field.name = 'ticket'
  field.value = ticket
  form.append(field)
  document.body.append(form)
  form.submit()
}`
const POLICY = [
  "default-src 'none'",
  `script-src 'sha256-${createHash('sha256').update(SCRIPT).digest('base64')}'`,
  'form-action https://*.mexerica.page',
  "frame-ancestors 'none'",
  "base-uri 'none'",
].join('; ')

/** The link that opens a private page once, in any browser. */
export const openerUrl = (slug: string, ticket: string) =>
  `${publicUrl('/mexerica-pages/open')}#${slug}.${ticket}`

/** Hands the code of a private page to its address. Public: it knows nothing on its own. */
export function createPageOpenerRoutes() {
  return new Hono().get('/open', (c) =>
    c.html(
      `<!doctype html><meta charset="utf-8"><title>Mexerica</title><body><script>${SCRIPT}</script></body>`,
      200,
      {
        'Content-Security-Policy': POLICY,
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow',
      },
    ),
  )
}
