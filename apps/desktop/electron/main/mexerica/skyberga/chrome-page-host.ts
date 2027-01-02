import { clipboard, ipcMain } from 'electron'

import { credentialServices } from '../../../../../../brand/credential-services.ts'
import { CHROME_PAGE_IPC } from '../../../../shared/mexerica/skyberga-chrome-permission.ts'
import { authSession } from '../../../auth-session.ts'
import { keychainFor, secureStorageEnabled } from '../../../auth/token-store.ts'
import { chromeExtensionPath } from '../chrome-agent/install.ts'
import { chromePageKeys } from './chrome-page-key.ts'
import { readChromeControls } from './chrome-page-remote.ts'
import { chromePageServer } from './chrome-page-server.ts'
import { frameOf } from './ipc.ts'

import type {
  ChromePagePermission,
  ChromePageScope,
} from '../../../../shared/mexerica/skyberga-chrome-permission.ts'
import type { TrustedFrame } from './ipc.ts'
import type { IpcMainInvokeEvent, WebContents } from 'electron'

type Read = Parameters<typeof readChromeControls>

export function createChromePageHost() {
  const keys = chromePageKeys(keychainFor(`${credentialServices.provider}.skyberga-chrome`))
  let route:
    | {
        account: string
        scope: ChromePageScope
        server: Awaited<ReturnType<typeof chromePageServer>>
      }
    | undefined
  let revision = 0
  const listeners = new Set<() => void>()
  const publish = () => {
    for (const listener of listeners) listener()
  }

  const available = () =>
    process.platform === 'darwin' &&
    process.env.MEXERICA_SKYBERGA_CHROME_PAGES === '1' &&
    secureStorageEnabled() &&
    Boolean(chromeExtensionPath())
  const close = () => {
    revision++
    route?.server.close()
    route = undefined
    publish()
  }
  const state = (): ChromePagePermission => ({
    available: available(),
    enabled: !!route && route.account === authSession.context().userId,
    scope: route?.scope ?? 'selected',
    sites: [],
  })

  async function begin(scope: ChromePageScope, allowed: () => boolean) {
    if (!available() || !allowed()) return false
    close()
    const mine = revision
    const context = authSession.context()
    const current = () => revision === mine && !context.signal.aborted && Boolean(context.token)
    const own = await keys(context.userId ?? '', true)

    if (!own || !current() || !allowed()) return false
    const ended = () => {
      if (revision === mine) close()
    }
    const server = await chromePageServer(own, ended)

    if (!current() || !allowed() || !context.userId) {
      server.close()

      return false
    }
    route = { account: context.userId, scope, server }
    context.signal.addEventListener('abort', ended, { once: true })
    const invite = server.invite(async () => current())

    if (!invite) return false
    const code = `skyberga.${invite.port}.${invite.secret}`

    try {
      await clipboard.writeText(code)
    } catch {
      close()

      return false
    }
    publish()
    setTimeout(
      () => {
        void clipboard
          .readText()
          .then((text) => {
            if (text === code) return clipboard.clear()
          })
          .catch(() => {})
      },
      Math.max(0, invite.expiresAt - Date.now()),
    ).unref()

    return current()
  }

  return {
    state,
    begin,
    close,
    availableFor(this: void, grant: Read[2]) {
      return (
        !!route && route.account === grant.userId && route.account === authSession.context().userId
      )
    },
    subscribe(listener: () => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    async read(
      this: void,
      person: Read[1],
      grant: Read[2],
      native: Read[3],
      canRead: Read[5],
      signal: AbortSignal,
    ) {
      const linked = route
      const account = authSession.context()

      if (!linked || linked.account !== grant.userId || linked.account !== account.userId)
        return { status: 'unavailable' } as const

      return readChromeControls(
        linked.server,
        person,
        grant,
        native,
        linked.scope,
        (origin) => route === linked && !account.signal.aborted && canRead(origin),
        AbortSignal.any([signal, account.signal]),
      )
    },
  }
}

export function registerChromePageHost(
  page: ReturnType<typeof createChromePageHost>,
  trusted: (sender: WebContents) => TrustedFrame | undefined,
) {
  const good = (event: IpcMainInvokeEvent) =>
    !!frameOf(event.sender, event.senderFrame, trusted(event.sender)) && !event.sender.isDestroyed()
  const subscribers = new Map<number, IpcMainInvokeEvent>()
  const off = page.subscribe(() => {
    for (const [id, event] of subscribers) {
      if (good(event)) event.senderFrame?.send(CHROME_PAGE_IPC.changed)
      else subscribers.delete(id)
    }
  })

  ipcMain.handle(CHROME_PAGE_IPC.state, (event) => {
    if (!good(event)) return null
    subscribers.set(event.sender.id, event)

    return page.state()
  })
  ipcMain.handle(CHROME_PAGE_IPC.begin, async (event, scope: unknown) => {
    const allowed = () => good(event) && event.sender.isFocused()

    if (!allowed() || (scope !== 'all' && scope !== 'selected')) return false

    return page.begin(scope, allowed).catch(() => false)
  })
  ipcMain.handle(CHROME_PAGE_IPC.disable, (event) => {
    if (!good(event)) return null
    page.close()

    return page.state()
  })

  return () => {
    off()
    subscribers.clear()
    page.close()
    ipcMain.removeHandler(CHROME_PAGE_IPC.state)
    ipcMain.removeHandler(CHROME_PAGE_IPC.begin)
    ipcMain.removeHandler(CHROME_PAGE_IPC.disable)
  }
}
