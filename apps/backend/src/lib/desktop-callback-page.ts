// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

// Connector OAuth callbacks must not end in a bare 302 to the nuphos:// deep
// link: a custom-scheme navigation never commits a document, so the provider's
// authorize page (and its submit spinner) would stay on screen forever. This
// page commits, then fires the same deep link from script.

import { browserCopy, browserFavicon, browserLanguage } from '@/mexerica/browser-brand'
import { browserPage } from '@/mexerica/browser-page'

import type { Context } from 'hono'

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export function desktopCallbackPage(deepLink: string): string {
  const href = escapeHtml(deepLink)
  const js = JSON.stringify(deepLink).replaceAll('<', '\\u003c')
  const page = browserPage({
    lang: browserLanguage,
    title: browserCopy.product,
    heading: browserCopy.callback.heading,
    body: `<p class="sub">${browserCopy.callback.instructions}</p><a class="btn" href="${href}">${browserCopy.open}</a>`,
    favicon: browserFavicon,
  })

  return `${page.slice(0, -'</body></html>'.length)}<script>location.href = ${js}</script></body></html>`
}

// Build the nuphos://<host> deep link from params and return the landing page
// as the response. Shared by every connector's OAuth /setup callback so the
// escaping boundary and page markup live in exactly one place.
export function desktopCallbackResponse(
  c: Context,
  baseUrl: string,
  params: Record<string, string>,
) {
  const u = new URL(baseUrl)

  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)

  return c.html(desktopCallbackPage(u.toString()))
}

/** Asks the person who finished GitHub's flow to confirm where the installation goes. */
export function githubInstallConfirmPage(args: {
  accountLogin: string
  teamName: string
  action: string
  state: string
}): string {
  return browserPage({
    lang: browserLanguage,
    title: browserCopy.product,
    heading: browserCopy.github.heading,
    body: `<p class="sub">${browserCopy.github.instructions(escapeHtml(args.teamName), escapeHtml(args.accountLogin))}</p><form method="post" action="${escapeHtml(args.action)}"><input type="hidden" name="state" value="${escapeHtml(args.state)}" /><button class="btn" type="submit">${browserCopy.connect}</button></form>`,
    favicon: browserFavicon,
  })
}
