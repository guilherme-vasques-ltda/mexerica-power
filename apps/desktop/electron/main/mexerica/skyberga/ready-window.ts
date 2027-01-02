// The next pill waits loaded and out of sight, so a click only has to show it. It belongs to nobody
// while it waits: main answers its page nothing, and a session that ends takes its own pill with it.
import { activeLocaleCode } from '../../i18n.ts'
import { isPanelRequest } from './host-wire.ts'
import { HUD_URL } from './hud-window.ts'
import { slidesIn } from './slides-in.ts'

import type { IpcMainInvokeEvent } from 'electron'
import type { createSkybergaHudWindow } from './hud-window.ts'

type Panel = ReturnType<typeof createSkybergaHudWindow>

/** Loading the next pill waits for the one that goes, and for the app that starts. */
const REST_MS = 3000
/** The app's window can go away between its two requests, and nobody else would take the pill off. */
const ALONE_MS = 15_000
/** Only the Mac was measured with a pill that waits. Elsewhere it is made when a session opens. */
const waits = process.platform === 'darwin'

/** `wanted`: somebody is signed in with Skyberga on, and no session is open. */
export function createReadyWindow(make: () => Panel, wanted: () => boolean) {
  let next: { panel: Panel; locale: string } | undefined
  let given: ((conversationId: string) => void) | undefined
  let shown = false
  let timer: ReturnType<typeof setTimeout> | undefined

  function drop() {
    const old = next?.panel.win

    next = undefined
    given = undefined
    shown = false
    clearTimeout(timer)
    if (old && !old.isDestroyed()) old.destroy()
  }
  function prepare() {
    if (next && (next.panel.win.isDestroyed() || next.locale !== activeLocaleCode())) drop()
    if (!next) {
      const made = { panel: make(), locale: activeLocaleCode() }

      const lost = () => next === made && drop()

      next = made
      made.panel.win.once('closed', lost)
      made.panel.ready.catch(lost)
    }

    return next.panel
  }
  /** With nothing open, loads the pill of the next click, or lets it go when Skyberga is off. */
  function rest() {
    if (!waits || shown) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (wanted()) prepare()
      else drop()
    }, REST_MS)
  }

  function giveUp() {
    if (!shown) return
    drop()
    rest()
  }

  rest()

  return {
    rest,
    /** At the click, before the server says whether a session opens. */
    show() {
      if (!waits || shown) return
      const panel = prepare()

      shown = true
      clearTimeout(timer)
      timer = setTimeout(giveUp, ALONE_MS)
      void panel.ready.then(
        () => {
          if (!shown || next?.panel !== panel) return
          panel.comesUp()
          slidesIn(panel)
        },
        () => undefined,
      )
    },
    /** For the session that opened. Its page learns now whose conversation this is. */
    take(conversationId: string) {
      const panel = prepare()
      const tell = given

      if (!shown) panel.comesUp()
      next = undefined
      given = undefined
      shown = false
      clearTimeout(timer)
      // After the caller has made it the pill of the session, or its page would not be trusted yet.
      queueMicrotask(() => tell?.(conversationId))

      return panel
    },
    /** No session opened after all. */
    giveUp,
    drop,
    /** The pill that waits, when it is its page that calls. */
    of: ({ sender, senderFrame }: Pick<IpcMainInvokeEvent, 'sender' | 'senderFrame'>) =>
      next?.panel.win.webContents === sender &&
      senderFrame === sender.mainFrame &&
      senderFrame.url === HUD_URL
        ? next.panel
        : undefined,
    /** Its page only asks whose conversation this is, and hears it once there is one. */
    answer: (request: unknown) =>
      isPanelRequest(request) && request.type === 'context'
        ? new Promise<string>((resolve) => {
            given = resolve
          })
        : null,
  }
}
