// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The page in the person's own browser. The guard asks the browser for its address through macOS
// Accessibility; a title is never proof, because the page itself can write it.
import { execFileSync } from 'node:child_process'

import { isOwnWebPage } from '../../../mexerica/own-desktop.ts'
import type { WindowAddress } from './safety-gate.ts'
import { bank, normalize } from './surface-policy.ts'

type Ask = (executable: string, args: string[]) => string

const ask: Ask = (executable, args) =>
  execFileSync(executable, args, {
    encoding: 'utf8',
    timeout: 500,
    maxBuffer: 16384,
    stdio: ['ignore', 'pipe', 'ignore'],
  })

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

/** The origin this browser window shows, or null unless every page in it is an ordinary one. */
export function ordinaryPage(
  executable: string,
  { appPid, windowId }: WindowAddress,
  run = ask,
): string | null {
  try {
    const { pages } = JSON.parse(run(executable, ['--page', String(appPid), String(windowId)])) as {
      pages?: unknown
    }

    return Array.isArray(pages) &&
      pages.length > 0 &&
      pages.every((page) => typeof page === 'string' && isOrdinary(page))
      ? (pages[0] as string)
      : null
  } catch {
    return null
  }
}
