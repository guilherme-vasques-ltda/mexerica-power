import { BrowserWindow } from 'electron'
import { showAppChoice } from '../../app-dialog.ts'
import { downloads } from './bridge.ts'
import { t } from '../../main/i18n.ts'
import { captureHeld } from '../vault-totp/capture-guard.ts'
import type { Session, WebContents, DownloadItem } from 'electron'

type Grant = { origin: string; until: number; readOnly: boolean }
const botSessions = new WeakSet<Session>()

export function botGrant(
  host: WebContents,
  browser: Session,
  profile: string,
  active: () => boolean,
) {
  botSessions.add(browser)
  let granted: Grant | undefined
  let revision = 0

  function permits(origin: string, write = false) {
    return !!(
      active() &&
      !captureHeld() &&
      granted &&
      granted.origin === origin &&
      Date.now() < granted.until &&
      !(write && granted.readOnly)
    )
  }
  async function request(origin: string) {
    if (permits(origin)) return true
    if (!active() || captureHeld() || !/^https?:\/\//u.test(origin)) return false
    const win = BrowserWindow.fromWebContents(host)

    if (!win || win.isDestroyed() || !win.isVisible()) return false
    const before = ++revision
    const response = await showAppChoice(win, {
      title: t('Browser profiles'),
      message: t('Allow this Bot to use this profile on this site for 15 minutes?'),
      detail: profile + '\n' + origin,
      alternateLabel: t('Read only'),
      confirmLabel: t('Ask before acting'),
    })

    if (!response || before !== revision || !active() || captureHeld()) return false
    granted = { origin, until: Date.now() + 15 * 60_000, readOnly: response === 'alternate' }

    return true
  }

  return {
    request,
    permits,
    revoke: () => {
      granted = undefined
      revision++
    },
  }
}

export function downloadAllowed(
  session: Session,
  item: DownloadItem,
  page: WebContents,
): 'default' | 'block' | 'prompt' {
  if (!botSessions.has(session)) return 'default'
  if (!page || !downloads.get(page)?.() || captureHeld()) return 'block'
  const win = BrowserWindow.fromWebContents(page.hostWebContents ?? page)

  if (!win?.isVisible()) return 'block'
  const origin = URL.parse(item.getURL())?.origin

  item.setSaveDialogOptions({ title: [t('Download file'), origin].filter(Boolean).join(' · ') })

  return 'prompt'
}
