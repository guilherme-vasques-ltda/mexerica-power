import { onPage, onWhite } from '../../main/local-runtime/browser-page.ts'
import { handBack } from '../../main/local-runtime/browser-hand-back.ts'
import { forgetPage } from '../browser-actions/index.ts'
import { captureHeld, holdCapture, onHold } from '../vault-totp/capture-guard.ts'
import { downloads, confirmAction, setLiveHandler } from './bridge.ts'
import type { AgentSession } from './bridge.ts'
import type { BrowserExecution, BrowserLiveTab } from '../../../shared/mexerica/browser-profiles.ts'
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
  execution?: BrowserExecution
  failed?: boolean
}
export function site(page: WebContents) {
  const url = URL.parse(page.getURL())

  return url && ['https:', 'http:'].includes(url.protocol) ? url.origin : ''
}
export function notifyHost(host: WebContents) {
  if (!host.isDestroyed()) host.send('browser:changed')
}

// The check returns one bit from an isolated world. Editable and embedded content
// stays out of the chat preview, including unrecognized or cross-origin forms.
const previewSafetyCheck = String.raw`
  Boolean(document.body && document.readyState !== 'loading' &&
    !document.querySelector('form, input, select, textarea, [contenteditable], [role=textbox], iframe, embed, object'))
`

async function safeToPreview(page: WebContents): Promise<boolean> {
  return (
    (await onPage(
      page,
      page.executeJavaScriptInIsolatedWorld(1001, [{ code: previewSafetyCheck }]),
      { ms: 1000, untilNavigation: true },
    ).catch(() => false)) === true
  )
}

export function setupLive(
  tabs: Map<WebContents, ControlledTab>,
  show: (page: WebContents, tab: ControlledTab, observe?: boolean) => Promise<unknown>,
  close: (page: WebContents, tab: ControlledTab) => Promise<boolean>,
  closing: (page: WebContents) => boolean,
  awaited: Map<string, () => void>,
  isOnScreen: (tab: string) => boolean,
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
    page.on('did-start-navigation', (_event, _url, _inPlace, mainFrame) => {
      if (!mainFrame) return
      tab.control.epoch++
      refresh()
    })
    page.on('did-navigate', () => {
      forgetPage(page)
      tab.control.epoch++
      refresh()
    })
    page.on('did-fail-load', (_event, code, _description, _url, mainFrame) => {
      if (mainFrame && code !== -3) fail(tab)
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
  const canCapture = (page: WebContents, tab: ControlledTab) =>
    !page.isDestroyed() &&
    !tab.window.isDestroyed() &&
    tab.window.isVisible() &&
    !captureHeld() &&
    !tab.control.release &&
    !tab.control.failed &&
    !isOnScreen(tab.dockTab ?? '') &&
    Boolean(site(page)) &&
    (!tab.control.grant || tab.control.grant.permits(site(page)))

  function begin(tab: ControlledTab, action: string, turn?: string, operation?: string) {
    const control = tab.control

    control.epoch++
    control.step = action
    control.failed = false
    control.execution = tab.dockTab && turn && operation ? { turn, operation } : undefined
    refresh()
  }

  function fail(tab: ControlledTab) {
    tab.control.epoch++
    tab.control.failed = true
    refresh()
  }

  setLiveHandler(async (host, req) => {
    const matches = () =>
      [...tabs].filter(
        ([page, tab]) =>
          tab.dock === req.session &&
          tab.team === req.team &&
          tab.dockTab &&
          !tab.window.isDestroyed() &&
          tab.window.webContents === host &&
          (!req.legacyOnly || (tab.conversation === req.session && !tab.control.execution)) &&
          (req.operation === undefined ||
            (tab.conversation === req.session &&
              tab.control.execution?.operation === req.operation &&
              (req.turn === undefined || tab.control.execution.turn === req.turn))) &&
          !page.isDestroyed() &&
          tab.control.active() &&
          !tab.control.stopped &&
          !closing(page),
      )
    const list = (): BrowserLiveTab[] =>
      matches().map(([page, tab]) => ({
        id: page.id,
        origin: tab.control.release || captureHeld() ? '' : site(page),
        profile: tab.control.profile.name,
        step: tab.control.step,
        dockTab: tab.dockTab ?? '',
        paused: !!tab.control.release,
        execution: tab.control.execution,
        dockVisible: isOnScreen(tab.dockTab ?? ''),
        previewAllowed: canCapture(page, tab),
        captureRevision: tab.control.epoch,
      }))
    const pair = matches().find(([page]) => page.id === req.id)

    if (!pair || req.action === 'list' || (req.operation !== undefined && !req.turn))
      return { tabs: list() }
    const [page, tab] = pair
    const control = tab.control
    const epoch = control.epoch

    if (req.action === 'frame' && !drawing.has(page) && canCapture(page, tab)) {
      drawing.add(page)
      try {
        const protectedPreview = req.operation !== undefined || req.legacyOnly === true

        if (protectedPreview && !(await safeToPreview(page))) return { tabs: list() }
        if (!canCapture(page, tab) || control.epoch !== epoch) return { tabs: list() }
        const image = await page.capturePage()
        const safe = !protectedPreview || (!page.isDestroyed() && (await safeToPreview(page)))

        if (
          safe &&
          !image.isEmpty() &&
          control.epoch === epoch &&
          canCapture(page, tab) &&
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
    if (req.action === 'open' && !captureHeld()) await show(page, tab, req.operation !== undefined)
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

  return { track, take, stop, approve, refresh, begin, fail }
}
