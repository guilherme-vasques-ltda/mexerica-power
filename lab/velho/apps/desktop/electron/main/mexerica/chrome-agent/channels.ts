import { BrowserWindow, clipboard, shell } from 'electron'

import { showAppDialog } from '../../../app-dialog.ts'
import { authSession } from '../../../auth-session.ts'
import { t } from '../../i18n.ts'
import { askMacPermission, readMacPermissions } from '../../mac-permissions.ts'

import { allowForegroundInput, chromeBridge, foregroundInputAllowed } from './controller.ts'
import { chromeExtensionPath } from './install.ts'

import type { IpcMainInvokeEvent } from 'electron'

const state = () => ({
  installed: Boolean(chromeExtensionPath()),
  connected: Boolean(chromeBridge.session),
  mac: process.platform === 'darwin',
  foreground: foregroundInputAllowed(),
  accessibility: readMacPermissions()?.accessibility === true,
})

type Action = 'status' | 'open' | 'pair' | 'disconnect' | 'accessibility' | 'foreground'

function inFront(event: IpcMainInvokeEvent): BrowserWindow | undefined {
  const window = BrowserWindow.fromWebContents(event.sender)

  return window?.isVisible() && window.isFocused() && event.senderFrame === event.sender.mainFrame
    ? window
    : undefined
}

async function invite(event: IpcMainInvokeEvent, window: BrowserWindow): Promise<void> {
  const account = authSession.context()
  const valid = () => Boolean(account.token && !account.signal.aborted && inFront(event))

  if (!chromeExtensionPath() || !valid()) return
  chromeBridge.cancelInvite()
  const approved = await showAppDialog(window, {
    title: t('Chrome profile'),
    message: t('Copy a one-time invitation for the Mexerica Chrome extension?'),
    detail: t('Paste it in the extension within 60 seconds.'),
    confirmLabel: t('Copy'),
  })

  if (!approved || !valid()) return
  const pairing = await chromeBridge.invite(async (origins) => {
    if (window.isDestroyed() || !window.isVisible() || account.signal.aborted) return false
    const accepted = await showAppDialog(window, {
      title: t('Chrome profile'),
      message: t('Allow agent tabs on these Chrome sites?'),
      detail: origins.join('\n'),
      confirmLabel: t('Connect'),
    })

    return accepted && valid()
  })

  if (!valid()) {
    chromeBridge.cancelInvite()

    return
  }
  const code = `${String(pairing.port)}.${pairing.secret}`

  await clipboard.writeText(code)
  setTimeout(
    () => {
      void clipboard
        .readText()
        .then((text) => {
          if (text === code) return clipboard.clear()

          return undefined
        })
        .catch(() => {})
    },
    Math.max(0, pairing.expiresAt - Date.now()),
  ).unref()
}

async function macPermission(
  window: BrowserWindow,
  event: IpcMainInvokeEvent,
  action: Action,
): Promise<void> {
  if (process.platform !== 'darwin') return
  if (action === 'foreground' && foregroundInputAllowed()) {
    allowForegroundInput(false)

    return
  }
  const confirmed = await showAppDialog(window, {
    title: t('macOS keyboard control'),
    message:
      action === 'foreground'
        ? t('Allow an agent to bring a permitted app to the front for keyboard input?')
        : t('Ask macOS to allow keyboard input through Accessibility?'),
    confirmLabel: t('Allow'),
  })

  if (!confirmed || !inFront(event)) return
  if (action === 'foreground') allowForegroundInput(true)
  else await askMacPermission('accessibility')
}

export const chromeAgentChannels = {
  'device:nativeControl': async (event: IpcMainInvokeEvent, action: Action) => {
    if (action === 'status') return state()
    const window = inFront(event)

    if (!window) return state()
    if (action === 'disconnect') chromeBridge.disconnect()
    if (action === 'open') {
      const directory = chromeExtensionPath()

      if (directory) await shell.openPath(directory)
    }
    if (action === 'pair') await invite(event, window)
    if (action === 'accessibility' || action === 'foreground')
      await macPermission(window, event, action)

    return state()
  },
}
