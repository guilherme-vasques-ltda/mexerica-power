import { onWhite } from '../../main/local-runtime/browser-page.ts'
import { handBack } from '../../main/local-runtime/browser-hand-back.ts'
import { forgetPage } from '../browser-actions/index.ts'
import { captureHeld, holdCapture, onHold } from '../vault-totp/capture-guard.ts'
import { downloads, confirmAction, setLiveHandler } from './bridge.ts'
import type { AgentSession } from './bridge.ts'
import type { BrowserLiveTab } from '../../../shared/mexerica/browser-profiles.ts'
import type { BrowserWindow, WebContents } from 'electron'

export type ControlledTab = {
  conversation: string
  dock: string
  team: string
  window: BrowserWindow
  dockTab?: string
  opener?: WebContents
  botId?: string
  control: Control
}
type Control = AgentSession & {
  epoch: number
  step: string
  busy: boolean
  release?: () => void
  stopped?: boolean
}
export function site(page: WebContents) {
  const url = URL.parse(page.getURL())

  return url && ['https:', 'http:'].includes(url.protocol) ? url.origin : ''
}
export function notifyHost(host: WebContents) {
  if (!host.isDestroyed()) host.send('browser:changed')
}

export function setupLive(
  tabs: Map<WebContents, ControlledTab>,
  show: (page: WebContents, tab: ControlledTab) => Promise<unknown>,
  close: (page: WebContents, tab: ControlledTab) => Promise<boolean>,
  closing: (page: WebContents) => boolean,
  awaited: Map<string, () => void>,
) {
  const hosts = () =>
    new Set(
      [...tabs.values()]
        .filter((t) => t.dockTab && !t.window.isDestroyed())
        .map((t) => t.window.webContents),
    )
  const refresh = () => {
    for (const host of hosts()) notifyHost(host)
  }

  onHold(() => {
    for (const [page, tab] of tabs) {
      tab.control.grant?.revoke()
      tab.control.epoch++
      forgetPage(page)
    }
    refresh()
  })
  const root = (control: Control) =>
    [...tabs].find(([, tab]) => tab.control === control && tab.dockTab)
  const end = (control: Control) => {
    control.epoch++
    control.stopped = true
    control.release?.()
    control.release = undefined
    refresh()
  }

  function track(page: WebContents, tab: ControlledTab) {
    downloads.set(
      page,
      () =>
        !tab.control.stopped &&
        !page.isDestroyed() &&
        !!tab.control.grant?.permits(site(page), true),
    )
    if (tab.dockTab) refresh()
    page.on('did-navigate', () => {
      forgetPage(page)
      tab.control.epoch++
      refresh()
    })
    page.once('destroyed', () => {
      forgetPage(page)
      if (tab.dockTab) {
        end(tab.control)
        if (!tab.window.isDestroyed()) notifyHost(tab.window.webContents)
      }
    })
  }
  async function take(control: Control, signal?: AbortSignal) {
    const pair = root(control)

    if (!pair || control.stopped || closing(pair[0])) throw new Error('Tab closed')
    const [page, tab] = pair

    if (tab.dockTab) awaited.delete(tab.dockTab)
    control.release ??= holdCapture(signal)
    refresh()
    try {
      await show(page, tab)
    } finally {
      if (tab.dockTab) awaited.delete(tab.dockTab)
    }
  }
  async function stop(control: Control) {
    const pair = root(control)

    if (!pair) return false
    control.stopped = true
    control.epoch++
    const [page, tab] = pair

    if (tab.dockTab) awaited.delete(tab.dockTab)
    for (const [popup, child] of tabs)
      if (child.control === control && popup !== page && !child.window.isDestroyed())
        child.window.destroy()
    const closed = await close(page, tab)

    if (!closed && !page.isDestroyed()) page.close()
    refresh()

    return closed
  }
  const drawing = new WeakSet<WebContents>()

  setLiveHandler(async (host, req) => {
    const matches = () =>
      [...tabs].filter(
        ([page, tab]) =>
          tab.dock === req.session &&
          tab.team === req.team &&
          tab.dockTab &&
          !tab.window.isDestroyed() &&
          tab.window.webContents === host &&
          !page.isDestroyed() &&
          tab.control.active() &&
          !tab.control.stopped &&
          !closing(page),
      )
    const list = (): BrowserLiveTab[] =>
      matches().map(([page, tab]) => ({
        id: page.id,
        origin: tab.control.release ? '' : site(page),
        profile: tab.control.profile.name,
        step: tab.control.step,
        dockTab: tab.dockTab ?? '',
        paused: !!tab.control.release,
      }))
    const pair = matches().find(([page]) => page.id === req.id)

    if (!pair || req.action === 'list') return { tabs: list() }
    const [page, tab] = pair
    const control = tab.control
    const epoch = control.epoch

    if (req.action === 'frame' && !captureHeld() && !drawing.has(page) && site(page)) {
      drawing.add(page)
      try {
        const image = await page.capturePage()

        if (
          !image.isEmpty() &&
          control.epoch === epoch &&
          !captureHeld() &&
          matches().some(([p]) => p === page)
        ) {
          const jpeg = onWhite(
            image.resize({ width: Math.min(720, image.getSize().width) }),
          ).toJPEG(70)

          return { tabs: list(), frame: 'data:image/jpeg;base64,' + jpeg.toString('base64') }
        }
      } finally {
        drawing.delete(page)
      }
    }
    if (req.action === 'open') await show(page, tab)
    if (req.action === 'pause') await take(control)
    if (req.action === 'stop') await stop(control)
    if (req.action === 'resume' && control.release) {
      if (tab.dockTab) awaited.delete(tab.dockTab)
      control.release()
      control.release = undefined
      control.epoch++
      refresh()
      handBack(tab.team, tab.conversation, page.id)
    }

    return { tabs: list() }
  })
  async function approve(page: WebContents, tab: ControlledTab, description: string) {
    const owner = root(tab.control)?.[1]

    if (!owner || owner.window.isDestroyed() || !site(page)) return false
    const epoch = tab.control.epoch
    const url = page.getURL()
    const ok = await confirmAction(
      owner.window.webContents,
      tab.control.profile.name,
      site(page),
      description,
    )

    return (
      ok &&
      epoch === tab.control.epoch &&
      !captureHeld() &&
      !page.isDestroyed() &&
      page.getURL() === url
    )
  }

  return { track, take, stop, approve, refresh }
}
