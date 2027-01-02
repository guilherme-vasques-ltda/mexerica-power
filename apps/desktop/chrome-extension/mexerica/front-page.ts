type BrowserPage = {
  installation: string
  windowId: number
  tabId: number
  documentId: string
  origin: string
}
type NativePage = {
  pid: number
  started: string
  windowId: number
  stepTab: string
}
export type FrontPage = BrowserPage & { native: NativePage }

function samePage({ native, ...page }: FrontPage, now: FrontPage): boolean {
  return (
    page.installation === now.installation &&
    page.windowId === now.windowId &&
    page.tabId === now.tabId &&
    page.documentId === now.documentId &&
    page.origin === now.origin &&
    native.pid === now.native.pid &&
    native.started === now.native.started &&
    native.windowId === now.native.windowId &&
    native.stepTab === now.native.stepTab
  )
}

export function frontPageLease(
  proved: FrontPage,
  expires: number,
  clock = () => performance.now(),
) {
  const page = { ...proved, native: { ...proved.native } }
  const sent = new Set<string>()
  let revoked = false

  function current(now: FrontPage | null, permitted: boolean): boolean {
    if (revoked || !permitted || !now || clock() >= expires || !samePage(page, now)) {
      revoked = true

      return false
    }

    return true
  }

  return {
    current,
    revoke() {
      revoked = true
    },
    once<T>(step: string, now: FrontPage | null, permitted: boolean, send: () => T) {
      if (!current(now, permitted) || sent.has(step)) return { dispatched: false } as const
      sent.add(step)

      return { dispatched: true, answer: send() } as const
    },
  }
}
