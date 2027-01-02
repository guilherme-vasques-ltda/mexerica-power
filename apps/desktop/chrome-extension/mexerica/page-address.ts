import { webOrigin } from '../../electron/mexerica/cua-browser-policy.ts'
import { chrome } from '../chrome-api.ts'

type Browser = Pick<typeof chrome, 'windows' | 'tabs' | 'webNavigation'>

export function pageAddress(browser: Browser = chrome) {
  let revision = 0
  let watching: number | undefined
  const change = () => revision++
  const navigates = ({ tabId }: { tabId?: number }) => {
    if (tabId === watching) change()
  }

  browser.windows.onFocusChanged.addListener(change)
  browser.tabs.onActivated.addListener(change)
  browser.tabs.onDetached.addListener((tabId) => navigates({ tabId }))
  browser.tabs.onRemoved.addListener((tabId) => navigates({ tabId }))
  browser.tabs.onReplaced.addListener((_, tabId) => navigates({ tabId }))
  browser.webNavigation.onBeforeNavigate.addListener(navigates)
  browser.webNavigation.onCommitted.addListener(navigates)
  browser.webNavigation.onHistoryStateUpdated.addListener(navigates)
  browser.webNavigation.onReferenceFragmentUpdated.addListener(navigates)

  async function lookup(mine: number) {
    const window = await browser.windows.getLastFocused({ windowTypes: ['normal'] })
    const windowId = window.id

    if (windowId === undefined || window.incognito || window.focused !== true) return null
    const active = await browser.tabs.query({ windowId, active: true })
    const tab = active[0]
    const tabId = tab?.id

    if (
      active.length !== 1 ||
      revision !== mine ||
      tabId === undefined ||
      tab?.active !== true ||
      tab.windowId !== windowId ||
      tab.incognito ||
      tab.status !== 'complete' ||
      tab.pendingUrl !== undefined
    )
      return null
    watching = tabId
    const frames = await browser.webNavigation.getAllFrames({ tabId })
    const roots = frames?.filter(({ frameId }) => frameId === 0)
    const root = roots?.[0]
    const origin = root && webOrigin(root.url)?.origin

    if (
      roots?.length !== 1 ||
      !root?.documentId ||
      !origin ||
      root.parentFrameId !== -1 ||
      root.documentLifecycle !== 'active' ||
      root.errorOccurred ||
      (root.tabId !== undefined && root.tabId !== tabId)
    )
      return null

    return { windowId, tabId, documentId: root.documentId, origin }
  }

  return async function start() {
    const mine = ++revision
    const one = await lookup(mine).catch(() => null)

    if (!one || revision !== mine) return null
    let alive = true
    const current = () => alive && revision === mine
    const verify = async () => {
      if (!current()) return false
      const again = await lookup(mine).catch(() => null)

      alive =
        current() &&
        !!again &&
        again.windowId === one.windowId &&
        again.tabId === one.tabId &&
        again.documentId === one.documentId &&
        again.origin === one.origin

      return alive
    }

    return { address: one, current, verify }
  }
}
