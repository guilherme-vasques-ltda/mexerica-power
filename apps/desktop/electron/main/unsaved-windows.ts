import type { BrowserWindow, IpcMain, WebContents } from 'electron'

type ProtectedWindow = {
  win: BrowserWindow
  dirty: boolean
  closing: boolean
  bypass: boolean
  review?: { id: number; reply: (yes: boolean) => void }
}

const windows = new Map<WebContents, ProtectedWindow>()
let reviewing = false
let serial = 0

export function initUnsavedWindows(ipcMain: IpcMain) {
  ipcMain.on('unsaved:changed', (event, dirty: unknown) => {
    const state = windows.get(event.sender)

    if (state && event.senderFrame === event.sender.mainFrame) state.dirty = dirty === true
  })
  ipcMain.on('unsaved:decision', (event, id: unknown, yes: unknown) => {
    const pending = windows.get(event.sender)?.review

    if (pending && pending.id === id && event.senderFrame === event.sender.mainFrame)
      pending.reply(yes === true)
  })
  ipcMain.handle('unsaved:confirmLogout', async (event) => {
    if (!windows.has(event.sender) || event.senderFrame !== event.sender.mainFrame) return false

    return confirmUnsavedWindows()
  })
}

export function confirmUnsavedWindows() {
  return new Promise<boolean>((resolve) => {
    reviewWindows(
      [...windows.values()],
      () => resolve(true),
      () => resolve(false),
    )
  })
}

/** Only one operation asks at a time. No window is destroyed before every review completes. */
function reviewWindows(states: ProtectedWindow[], proceed: () => void, cancel = () => {}) {
  if (reviewing) {
    cancel()

    return
  }
  const dirty = states.filter((state) => state.dirty && !state.bypass && !state.win.isDestroyed())

  if (!dirty.length) {
    proceed()

    return
  }

  reviewing = true
  void (async () => {
    const asked = new Set<ProtectedWindow>()
    let confirmed = true

    try {
      // A person can edit in another window while the first review is open.
      const nextWindow = () =>
        states.find(
          (state) => state.dirty && !state.bypass && !state.win.isDestroyed() && !asked.has(state),
        )

      for (let next = nextWindow(); next; next = nextWindow()) {
        asked.add(next)
        if (!(await askWindow(next, 'unsaved:review'))) {
          confirmed = false
          break
        }
      }
    } finally {
      await Promise.all(
        [...asked]
          .filter(
            (state) =>
              !state.bypass &&
              !state.win.isDestroyed() &&
              !state.win.webContents.isCrashed() &&
              !state.win.webContents.isLoadingMainFrame(),
          )
          .map((state) => askWindow(state, 'unsaved:finish', confirmed)),
      )
      reviewing = false
    }
    if (confirmed) proceed()
    else cancel()
  })()
}

function askWindow(
  state: ProtectedWindow,
  channel: 'unsaved:review' | 'unsaved:finish',
  confirmed?: boolean,
) {
  const { win } = state

  if (channel === 'unsaved:review') {
    win.show()
    win.focus()
  }

  return new Promise<boolean>((resolve) => {
    const id = ++serial

    state.review = {
      id,
      reply: (yes) => {
        state.review = undefined
        resolve(yes)
      },
    }
    win.webContents.send(channel, id, confirmed)
  })
}

/** Returns whether a quit must wait for the renderer decisions. */
export function guardAppQuit(proceed: () => void) {
  const states = [...windows.values()]

  if (!reviewing && !states.some((state) => state.dirty && !state.bypass)) return false
  reviewWindows(states, proceed)

  return true
}

export function reloadWithUnsavedGuard(win: BrowserWindow) {
  const state = windows.get(win.webContents)

  reviewWindows(state ? [state] : [], () => win.webContents.reload())
}

/** Account revocation or a completed account change must reload the previous account's view. */
export function reloadAfterAccountChange(win: BrowserWindow) {
  const state = windows.get(win.webContents)

  if (state) {
    state.review?.reply(false)
    state.bypass = true
    state.dirty = false
  }
  win.webContents.reload()
}

export function protectWindow(win: BrowserWindow) {
  const contents = win.webContents
  const state: ProtectedWindow = { win, dirty: false, closing: false, bypass: false }

  windows.set(contents, state)
  contents.on('destroyed', () => {
    state.review?.reply(false)
    windows.delete(contents)
  })
  contents.on('render-process-gone', () => {
    state.review?.reply(false)
    state.dirty = false
    state.bypass = false
  })
  contents.on('did-start-navigation', (details) => {
    if (details.isMainFrame && !details.isSameDocument) state.review?.reply(false)
  })
  contents.on('did-finish-load', () => {
    state.bypass = false
    state.closing = false
  })
  contents.on('will-prevent-unload', (event) => {
    if (state.bypass) {
      // Electron cancels the renderer's veto when this event is prevented.
      event.preventDefault()

      return
    }
    if (!state.dirty) {
      // A different editor's beforeunload vetoed this close; a later reload must not close.
      state.closing = false

      return
    }
    if (state.closing) {
      state.closing = false
      reviewWindows([state], () => win.close())
    } else reloadWithUnsavedGuard(win)
  })

  return (event: Electron.Event) => {
    if (!state.bypass && (state.dirty || reviewing)) {
      event.preventDefault()
      reviewWindows([state], () => win.close())
    } else state.closing = true
  }
}
