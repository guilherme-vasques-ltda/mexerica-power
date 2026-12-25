// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The page in the person's own browser. The guard asks the browser for its address through macOS
// Accessibility; a title is never proof, because the page itself can write it.
import { isOwnWebPage } from '../../../mexerica/own-desktop.ts'
import { confirmReason } from './confirm-policy.ts'
import { bank, normalize } from './surface-policy.ts'

/** Saved passwords on the web: the same managers whose apps are always refused. */
const PASSWORD_SITES = [
  'passwords.google.com',
  'bitwarden.com',
  'bitwarden.eu',
  '1password.com',
  '1password.eu',
  '1password.ca',
  'lastpass.com',
  'dashlane.com',
  'pass.proton.me',
]

/** What a browser opens by itself on its first run or after an update. Nothing of the person is there. */
const GREETING_PAGES = new Set(['whats-new', 'welcome', 'intro'])
const BROWSER_SCHEMES = new Set(['chrome:', 'edge:', 'brave:'])

/** A page of the open web, an empty tab or a browser's greeting; payments, passwords, settings and files are not. */
function isOrdinary(value: string): boolean {
  if (!URL.canParse(value)) return false
  const { protocol, hostname, href } = new URL(value)

  if (href === 'about:blank' || hostname === 'newtab' || hostname === 'new-tab-page') return true
  if (BROWSER_SCHEMES.has(protocol) && GREETING_PAGES.has(hostname)) return true

  // A final dot names the same host and would slip past every list of hosts.
  if (hostname.endsWith('.')) return false

  return (
    (protocol === 'https:' || protocol === 'http:') &&
    !isOwnWebPage(value) &&
    confirmReason({ url: value }) === null &&
    !PASSWORD_SITES.some((site) => hostname === site || hostname.endsWith('.' + site)) &&
    !bank.test(normalize(hostname.replaceAll('.', ' ')))
  )
}

/** The page this browser window shows, or null unless every page in it is an ordinary one. */
export function ordinaryPage(pages: unknown): string | null {
  return Array.isArray(pages) &&
    pages.length > 0 &&
    pages.every((page) => typeof page === 'string' && isOrdinary(page))
    ? (pages[0] as string)
    : null
}

export function ordinaryOrigin(pages: unknown): string | null {
  const page = Array.isArray(pages) && pages.length === 1 && ordinaryPage(pages)

  if (!page) return null
  const url = new URL(page)

  return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null
}
