// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { fileURLToPath } from 'node:url'
import { BrowserWindow } from 'electron'
import { secureStorageEnabled } from '../../../auth/token-store.ts'
import { holdCapture } from '../../../mexerica/vault-totp/capture-guard.ts'
import { createCredentialFlow } from './credential-flow.ts'
import {
  CREDENTIAL_ACTION,
  credentialPage,
  credentialTitle,
  MAX_CREDENTIAL_HEIGHT,
} from './credential-page.ts'
import type { Event, WebContents, WebContentsDidStartNavigationEventParams } from 'electron'
import type { CredentialActions } from './credential-flow.ts'
import type { CredentialSlot } from './credential-page.ts'

type CredentialWindow = CredentialActions & { slot: CredentialSlot; ending?: string }
const WIDTH = 460
const MIN_HEIGHT = 200
const GOOGLE_KEYS = 'https://aistudio.google.com/apikey'
const OPENAI_KEYS = 'https://platform.openai.com/api-keys'
const keyPages: Record<CredentialSlot, string> = {
  byok: 'https://console.typesafe.ai/keys',
  openrouter: 'https://openrouter.ai/settings/keys',
  gemini: GOOGLE_KEYS,
  gemini_live: GOOGLE_KEYS,
  openai: OPENAI_KEYS,
  openai_realtime: OPENAI_KEYS,
}

export function credentialDialogs(stop: () => Promise<void>) {
  let opening = false

  return async (sender: WebContents, actions: CredentialWindow): Promise<boolean> => {
    if (opening || process.platform !== 'darwin' || !secureStorageEnabled() || !actions.current())
      return false
    const parent = BrowserWindow.fromWebContents(sender)

    if (!parent || parent.isDestroyed() || !parent.isVisible()) return false
    opening = true
    const release = holdCapture()
    const flow = createCredentialFlow(actions)
    let window: BrowserWindow | undefined
    let timer: ReturnType<typeof setInterval> | undefined
    let initialSize: ReturnType<typeof setTimeout> | undefined
    let pending: ReturnType<typeof flow.run> | undefined
    let blockDownloads: (() => void) | undefined
    let detachParent: (() => void) | undefined

    try {
      await stop()
      if (parent.isDestroyed() || !flow.current()) return false

      return await new Promise<boolean>((resolve) => {
        window = new BrowserWindow({
          parent,
          modal: true,
          width: WIDTH,
          height: MIN_HEIGHT,
          useContentSize: true,
          show: false,
          resizable: false,
          minimizable: false,
          fullscreenable: false,
          title: credentialTitle(actions.slot),
          webPreferences: {
            preload: fileURLToPath(new URL('./skyberga-credential-preload.cjs', import.meta.url)),
            partition: 'skyberga-credential-dialog',
            sandbox: true,
            contextIsolation: true,
            nodeIntegration: false,
            devTools: false,
            spellcheck: false,
          },
        })
        const win = window
        const contents = win.webContents
        let saved = false
        let ready = false
        let height: number | undefined
        let shown = false
        const dismiss = () => {
          flow.close()
          if (!win.isDestroyed()) win.destroy()
        }
        const onNavigation = (event: Event<WebContentsDidStartNavigationEventParams>) => {
          if (event.isMainFrame && !event.isSameDocument) dismiss()
        }
        const show = () => {
          if (!ready || height === undefined || shown) return
          if (!flow.current()) return dismiss()
          clearTimeout(initialSize)
          shown = true
          win.show()
          win.focus()
        }

        sender.once('destroyed', dismiss)
        sender.on('did-start-navigation', onNavigation)
        detachParent = () => {
          sender.removeListener('destroyed', dismiss)
          sender.removeListener('did-start-navigation', onNavigation)
        }
        win.once('closed', () => resolve(saved))
        win.setContentProtection(true)
        win.setMenuBarVisibility(false)
        contents.session.setPermissionRequestHandler((_wc, _permission, grant) => grant(false))
        contents.session.setPermissionCheckHandler(() => false)
        const session = contents.session
        const denyDownload = (event: Event) => event.preventDefault()

        session.on('will-download', denyDownload)
        blockDownloads = () => session.removeListener('will-download', denyDownload)
        contents.setWindowOpenHandler(() => ({ action: 'deny' }))
        contents.on('will-navigate', (event) => event.preventDefault())
        contents.on('will-redirect', (event) => event.preventDefault())
        contents.on('render-process-gone', dismiss)
        contents.on('preload-error', dismiss)
        const url = credentialPage(
          actions.slot,
          Boolean(actions.ending),
          Boolean(actions.remove),
          Boolean(actions.reuse),
        )

        contents.ipc.handle(CREDENTIAL_ACTION, async (event, ...args: unknown[]) => {
          if (
            event.sender !== contents ||
            event.senderFrame !== contents.mainFrame ||
            event.senderFrame?.url !== url
          )
            return 'denied'
          if (args.length === 1 && args[0] === 'cancel') {
            dismiss()

            return 'cancelled'
          }
          if (args.length === 1 && args[0] === 'paste') {
            if (!win.isFocused() || !flow.current() || pending) return 'denied'
            contents.paste()

            return 'pasted'
          }
          if (args.length === 1 && args[0] === 'ending') {
            return flow.current() && actions.ending ? actions.ending : null
          }
          if (args[0] === 'keys') {
            if (args.length !== 1) return 'denied'
            try {
              const { shell } = await import('electron')

              if (!flow.current() || !win.isFocused() || pending) return 'denied'
              await shell.openExternal(keyPages[actions.slot])

              return 'opened'
            } catch {
              return 'failed'
            }
          }
          if (args[0] === 'size') {
            const measured = args[1]

            if (
              args.length !== 2 ||
              typeof measured !== 'number' ||
              !Number.isSafeInteger(measured) ||
              !flow.current()
            )
              return 'denied'
            const next = Math.min(MAX_CREDENTIAL_HEIGHT, Math.max(MIN_HEIGHT, measured))

            if (next !== height) {
              win.setContentSize(WIDTH, next)
              height = next
            }
            show()

            return 'sized'
          }
          const arity = args[0] === 'remove' || args[0] === 'reuse' ? 1 : 2

          if (args.length !== arity || pending) return 'denied'
          pending = flow.run(args[0], args[1])
          const result = await pending

          pending = undefined

          if (result === 'saved') {
            saved = true
            dismiss()
          }

          return result
        })
        timer = setInterval(() => {
          if (!flow.current()) dismiss()
        }, 250)
        initialSize = setTimeout(dismiss, 5000)
        win.once('ready-to-show', () => {
          ready = true
          show()
        })
        void contents.loadURL(url).catch(dismiss)
      })
    } catch {
      return false
    } finally {
      flow.close()
      if (timer) clearInterval(timer)
      clearTimeout(initialSize)
      if (window && !window.isDestroyed()) window.destroy()
      blockDownloads?.()
      detachParent?.()
      await pending
      release()
      opening = false
    }
  }
}

export type OpenCredentialDialog = ReturnType<typeof credentialDialogs>
