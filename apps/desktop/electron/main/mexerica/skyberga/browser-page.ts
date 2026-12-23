// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The page in the person's own browser. The guard asks the browser for its address through macOS
// Accessibility; a title is never proof, because the page itself can write it.
import { isOwnWebPage } from '../../../mexerica/own-desktop.ts'
import { bank, normalize } from './surface-policy.ts'

/** A page of the open web or an empty tab; settings, saved passwords, extensions and files are not. */
function isOrdinary(value: string): boolean {
  if (!URL.canParse(value)) return false
  const { protocol, hostname, href } = new URL(value)

  if (href === 'about:blank' || hostname === 'newtab' || hostname === 'new-tab-page') return true

  return (
    (protocol === 'https:' || protocol === 'http:') &&
    !isOwnWebPage(value) &&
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
