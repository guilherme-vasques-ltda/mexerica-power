// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow } from 'electron'

import { changelogFeedUrl } from '../../src/mexerica/product-urls.ts'
import { CHANGELOG_ENABLED } from '../mexerica/release-channel.ts'

import { parseChangelogFeed } from './changelog-feed.ts'
import { onMainLocaleChange } from './i18n-electron.ts'
import { activeLocaleCode } from './i18n.ts'

import type { ChangelogEntry } from './changelog-feed.ts'

export type ChangelogState = { kind: 'unavailable' } | { kind: 'ready'; entries: ChangelogEntry[] }

const POLL_INTERVAL_MS = 6 * 60 * 60 * 1000
const FETCH_TIMEOUT_MS = 10_000

let changelogState: ChangelogState = { kind: 'unavailable' }
let changelogTimer: ReturnType<typeof setInterval> | null = null
let fetchInFlight = false

function setChangelogState(next: ChangelogState) {
  changelogState = next
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('changelog:status', next)
  }
}

export function getChangelogState(): ChangelogState {
  return changelogState
}

export async function fetchChangelogOnce() {
  if (!CHANGELOG_ENABLED) {
    setChangelogState({ kind: 'unavailable' })

    return
  }
  if (fetchInFlight) return
  fetchInFlight = true
  const feedUrl = changelogFeedUrl(activeLocaleCode())
  const stale = () => feedUrl !== changelogFeedUrl(activeLocaleCode())

  try {
    const res = await fetch(feedUrl, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    })

    if (!res.ok) throw new Error(`changelog feed http ${String(res.status)}`)
    const entries = parseChangelogFeed(await res.json())

    if (stale()) return
    if (entries && entries.length > 0) setChangelogState({ kind: 'ready', entries })
    else setChangelogState({ kind: 'unavailable' })
  } catch {
    // Expected until the landing-page feed ships, and on any network failure:
    // the What's New UI simply stays hidden. Never surface this to the user.
    setChangelogState({ kind: 'unavailable' })
  } finally {
    fetchInFlight = false
    // The language changed while this request ran: read the feed in the new one.
    if (stale()) void fetchChangelogOnce()
  }
}

export function startChangelogPolling() {
  if (changelogTimer) return
  void fetchChangelogOnce()
  onMainLocaleChange(() => void fetchChangelogOnce())
  changelogTimer = setInterval(() => void fetchChangelogOnce(), POLL_INTERVAL_MS)
}
