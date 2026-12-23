export type DownloadReport = {
  name: string
  url: string
  state: 'in_progress' | 'completed' | 'canceled'
  path?: string
  bytes?: number
  error?: string
}

type TrackedDownload = DownloadReport & { guid: string; tabId: number; startedAt: number }

const MAX_TRACKED = 50
const tracked: TrackedDownload[] = []

/** Follows the downloads a controlled tab starts, from the browser's own events. */
export function onDownloadEvent(
  tabId: number,
  method: string,
  params: Record<string, unknown> | undefined,
): void {
  if (!params) return
  if (method === 'Page.downloadWillBegin') {
    tracked.push({
      guid: String(params.guid ?? ''),
      tabId,
      startedAt: Date.now(),
      name: String(params.suggestedFilename ?? ''),
      url: String(params.url ?? '').slice(0, 1000),
      state: 'in_progress',
    })
    if (tracked.length > MAX_TRACKED) tracked.shift()

    return
  }
  if (method !== 'Page.downloadProgress') return
  const item = tracked.find((download) => download.guid === params.guid)

  if (!item) return
  if (params.state === 'completed') item.state = 'completed'
  if (params.state === 'canceled') item.state = 'canceled'
  if (typeof params.receivedBytes === 'number') item.bytes = params.receivedBytes
}

export function startedDownloads(tabId: number, since: number): boolean {
  return tracked.some((item) => item.tabId === tabId && item.startedAt >= since)
}

/** Adds where the file was saved, which only the optional downloads permission can tell. */
async function withPath(item: TrackedDownload): Promise<DownloadReport> {
  const { guid: _guid, tabId: _tabId, startedAt, ...report } = item
  const [saved] = chrome.downloads
    ? await chrome.downloads
        .search({
          url: item.url,
          startedAfter: new Date(startedAt - 3000).toISOString(),
          orderBy: ['-startTime'],
          limit: 1,
        })
        .catch(() => [])
    : []

  if (!saved) return report

  return {
    ...report,
    ...(saved.filename ? { path: saved.filename } : {}),
    ...(saved.state === 'complete' ? { state: 'completed' as const } : {}),
    ...(saved.state === 'interrupted' ? { state: 'canceled' as const } : {}),
    ...(saved.error ? { error: saved.error } : {}),
    bytes: saved.bytesReceived,
  }
}

export async function reportDownloads(
  tabIds: ReadonlySet<number>,
  options: { since?: number; waitMs?: number } = {},
): Promise<DownloadReport[]> {
  const mine = tracked.filter(
    (item) => tabIds.has(item.tabId) && item.startedAt >= (options.since ?? 0),
  )
  const deadline = Date.now() + (options.waitMs ?? 0)

  while (mine.some((item) => item.state === 'in_progress') && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  return Promise.all(mine.map(withPath))
}
