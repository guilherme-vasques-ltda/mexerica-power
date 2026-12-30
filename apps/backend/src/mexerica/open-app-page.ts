import { escapeHtml } from '@/lib/email'

import { browserCopy, browserFavicon, browserLanguage } from './browser-brand'
import { browserPage } from './browser-page'

/** A page that fires an app link at once and offers the same link as a button. */
export function openAppPage(opts: {
  title: string
  heading: string
  instructions: string
  url: string
}): string {
  const page = browserPage({
    lang: browserLanguage,
    title: opts.title,
    heading: opts.heading,
    body: `<p class="sub">${opts.instructions}</p><a class="btn" href="${escapeHtml(opts.url)}">${browserCopy.open}</a>`,
    favicon: browserFavicon,
  })

  return `${page.slice(0, -'</body></html>'.length)}<script>location.href = ${JSON.stringify(opts.url)}</script></body></html>`
}
