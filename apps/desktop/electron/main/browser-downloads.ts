// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { holdRestart } from '../mexerica/restart-activity.ts'

import type { DownloadItem, Session, WebContents } from 'electron'

export function holdBrowserDownload(item: DownloadItem) {
  const release = holdRestart()

  item.once('done', release)
}

/**
 * Whether a download should be dropped as a repeat of one already asked about.
 *
 * A Dock tab whose address is a file (an agent opened a PDF or .docx link) has
 * no page: loading the tab is the download. The tab reloads each time it moves
 * or remounts, so the save dialog came back on every chat switch even after the
 * user cancelled it. Such a tab asks once per file in a run. A download started
 * from a link on a loaded page always asks.
 */
export function isRepeatTabDownload(
  asked: Set<string>,
  item: Pick<DownloadItem, 'getURL' | 'getURLChain'>,
  contents: Pick<WebContents, 'getURL'> | undefined,
  navigationUrl?: string,
): boolean {
  const chain = item.getURLChain()
  const url = chain[0] ?? item.getURL()
  const page = contents?.getURL() ?? ''

  const tabNavigation = navigationUrl !== undefined && chain.includes(navigationUrl)

  if (!tabNavigation && page !== '' && page !== 'about:blank' && !chain.includes(page)) return false
  if (asked.has(url)) return true
  asked.add(url)

  return false
}

/**
 * Cancels the browser session's repeated tab downloads before Electron shows a save dialog.
 * `save` first takes the downloads it saves itself (an agent's tabs), which never ask.
 */
export function guardBrowserDownloads(
  browserSession: Pick<Session, 'on'>,
  save: (item: DownloadItem, contents: WebContents) => boolean = () => false,
  allow?: (item: DownloadItem, page: WebContents) => 'default' | 'block' | 'prompt',
) {
  const asked = new Set<string>()
  const navigating = new WeakMap<WebContents, string>()

  browserSession.on('will-download', (event, item, contents) => {
    const decision = allow?.(item, contents)

    if (decision === 'block') {
      event.preventDefault()

      return
    }
    const url = navigating.get(contents)

    navigating.delete(contents)
    // Without setSavePath Electron waits for the person to choose a destination.
    if (decision !== 'prompt' && save(item, contents)) {
      holdBrowserDownload(item)

      return
    }
    if (isRepeatTabDownload(asked, item, contents, url)) event.preventDefault()
    else holdBrowserDownload(item)
  })

  return (contents: WebContents) => {
    contents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) navigating.set(contents, details.url)
    })
    // Renderer navigation includes clicked links; keep those downloads available.
    contents.on('will-navigate', () => navigating.delete(contents))
    contents.on('did-navigate', () => navigating.delete(contents))
  }
}
