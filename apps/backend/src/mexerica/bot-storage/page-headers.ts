import { SANDBOX_CDNS } from '../../../../../packages/page-export/src/cdns.ts'

/**
 * How an interactive page a Bot made is served to a browser. The sandbox gives it an origin of its
 * own, so it reaches no cookie or storage of this server, and the policy lets it load only what its
 * preview in the app may load (artifactSandbox.ts). Its links open outside the sandbox.
 */
const CDNS = SANDBOX_CDNS.join(' ')

export const pageHeaders = {
  'Content-Type': 'text/html; charset=utf-8',
  'Content-Disposition': 'inline',
  'Content-Security-Policy': [
    'sandbox allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox',
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' ${CDNS}`,
    `style-src 'unsafe-inline' ${CDNS}`,
    'img-src data: blob:',
    `font-src data: ${CDNS}`,
    'media-src data: blob:',
    'worker-src blob:',
    "connect-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy':
    'camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()',
  'X-Robots-Tag': 'noindex, nofollow',
}
