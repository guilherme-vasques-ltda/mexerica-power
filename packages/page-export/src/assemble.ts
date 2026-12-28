// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A page that works anywhere, offline and forever: one file with everything it loads inline and a
// policy that forbids any further load. What could not be inlined is listed, so the person hears
// about it instead of finding a broken page later.
import { Inliner } from './inliner.ts'

export { PageTooLargeError } from './inliner.ts'

export type FetchedAsset = { contentType: string; bytes: Uint8Array }
export type FetchAsset = (url: string) => Promise<FetchedAsset | null>

/** How the caller says what cannot be saved ahead; a file that failed is said by its address. */
export type MissingTexts = {
  liveData: string
  remoteModule: string
  importsMore: (url: string) => string
}

export type AssembledPage = { content: string; missing: string[] }

/** Nothing in the file can reach the network: all it needs is inline. */
export const EXPORT_POLICY = [
  "default-src 'none'",
  "script-src 'unsafe-inline' 'unsafe-eval'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  'worker-src blob:',
  "connect-src 'none'",
  "frame-src 'none'",
  "form-action 'none'",
  "base-uri 'none'",
].join('; ')

const LIVE_FETCH = /\b(?:fetch|EventSource|WebSocket)\s*\(\s*["'`](?:https?|wss?):/

// A viewport when the page brought none, and defaults that keep media inside a
// narrow pane or a phone screen. :where() gives them no specificity, so the
// artifact's rules win. The downloaded file (artifactExport.ts) gets them too.
const VIEWPORT =
  '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
export const RESPONSIVE_DEFAULTS_CSS =
  ':where(html){-webkit-text-size-adjust:100%;text-size-adjust:100%}' +
  ':where(img,video,canvas){max-width:100%;height:auto}' +
  ':where(svg,iframe,embed,object,table){max-width:100%}:where(pre){overflow-x:auto}'
const META = /<meta\b[^>]*/gi
const NAMED_VIEWPORT = /\bname\s*=\s*["']?viewport\b/i

/**
 * The artifact's markup after a fixed head: `head` first, so nothing the page
 * writes can come before it, then a charset, a viewport if the page brought
 * none, and the responsive defaults. The page is appended unparsed; the HTML
 * parser folds its own doctype, <html> and <head> into this document.
 */
export function withPageHead(html: string, head: string): string {
  const viewport = html.match(META)?.some((tag) => NAMED_VIEWPORT.test(tag)) ? '' : VIEWPORT

  return `<!doctype html><html><head>${head}<meta charset="utf-8">${viewport}<style>${RESPONSIVE_DEFAULTS_CSS}</style></head>${html}`
}

export async function assemblePage(
  page: { kind: 'html' | 'svg'; title: string; content: string },
  fetcher: FetchAsset,
  texts: MissingTexts,
  maxBytes?: number,
): Promise<AssembledPage> {
  const inliner = new Inliner(fetcher, texts, maxBytes)
  const markup = await inliner.markup(page.content)
  const content =
    page.kind === 'svg'
      ? markup
      : withPageHead(
          markup,
          `<meta http-equiv="Content-Security-Policy" content="${EXPORT_POLICY}">` +
            `<title>${escapeText(page.title)}</title>`,
        )

  // Data a script asks for at run time cannot be saved ahead; say so.
  if (LIVE_FETCH.test(page.content)) inliner.missing.add(texts.liveData)

  return { content, missing: [...inliner.missing] }
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
