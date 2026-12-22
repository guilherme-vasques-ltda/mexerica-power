// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The document an email's HTML is shown as. It comes from anyone, so it never runs code and never
// shares the app's origin: no allow-scripts, no allow-same-origin. `allow-popups` only lets a click
// on a link reach the main window's open handler, which opens web links outside the app and denies
// the window. The frame keeps the file preview's name, so the main process stops it navigating.
import { stripResourceHints } from '../../components/agent/artifacts/resourceHints.ts'

import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

export { FILE_PREVIEW_FRAME_NAME as MAIL_FRAME_NAME } from '../../components/agent/artifacts/filePreviewFrameName.ts'

export const MAIL_FRAME_SANDBOX = 'allow-popups'

/** Remote images load only for the one message the person asked them for. */
export const mailCsp = (images: boolean) =>
  [
    "default-src 'none'",
    images ? 'img-src data: https:' : 'img-src data:',
    "style-src 'unsafe-inline'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ')

/** Email is written for a white page, so it keeps one in both themes. */
const STYLE =
  'html{color-scheme:light;background:#fff}' +
  'body{margin:16px;font:13px/1.5 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;overflow-wrap:anywhere}' +
  'img,table{max-width:100%}img{height:auto}pre{white-space:pre-wrap}'

export function mailSrcDoc(html: string, images: boolean, parse?: HtmlParser): string {
  return (
    '<!doctype html><html><head>' +
    `<meta http-equiv="Content-Security-Policy" content="${mailCsp(images)}">` +
    '<meta name="referrer" content="no-referrer">' +
    '<meta http-equiv="x-dns-prefetch-control" content="off">' +
    '<meta charset="utf-8"><base target="_blank">' +
    `<style>${STYLE}</style></head><body>` +
    stripResourceHints(html, parse) +
    '</body></html>'
  )
}
