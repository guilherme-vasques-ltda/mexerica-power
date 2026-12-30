import { app, nativeImage, powerMonitor, Tray } from 'electron'

import { parsePendingQuestionIndicator } from '../../../shared/mexerica/question-indicator.ts'
import { focusAgentNotification } from '../../agent/notify.ts'
import { authSession } from '../../auth-session.ts'
import { accountOf } from '../account-leave-core.ts'
import { onMainLocaleChange } from '../i18n-electron.ts'
import { t } from '../i18n.ts'
import { focusedAppWindow, isWorkspaceHost } from '../windows.ts'

import { appIconPath, onAppIconApplied, readAppIcon } from './app-icon.ts'

import type { PendingQuestionIndicator } from '../../../shared/mexerica/question-indicator.ts'
import type { BrowserWindow, WebContents } from 'electron'

const SNAPSHOT_MS = 130_000 // Chromium can batch background timers once a minute.
const snapshots = new Map<WebContents, { value: PendingQuestionIndicator; expires: number }>()
const watching = new WeakSet<WebContents>()
let started = false
let locked = false
let tray: Tray | null = null
let expiry: ReturnType<typeof setTimeout> | undefined

function snapshot(window = focusedAppWindow()) {
  if (locked || !window || window.isDestroyed()) return null
  const entry = snapshots.get(window.webContents)

  return entry &&
    entry.expires > Date.now() &&
    entry.value.owner === accountOf(authSession.context())
    ? entry
    : null
}

function icon() {
  return nativeImage
    .createFromPath(appIconPath(readAppIcon()))
    .resize({ width: 18, height: 18, quality: 'best' })
}

function open(window: BrowserWindow | null) {
  const value = snapshot(window)?.value

  if (!value || !window) return
  focusAgentNotification(window, {
    owner: value.owner,
    teamId: value.teamId,
    sessionId: value.sessionId,
    target: { kind: 'question', toolCallId: value.questionId },
  })
}

function render() {
  clearTimeout(expiry)
  const entry = snapshot()

  if (!entry) {
    tray?.destroy()
    tray = null

    return
  }
  if (!tray) {
    tray = new Tray(icon())
    tray.on('click', () => open(focusedAppWindow()))
  }
  const { count } = entry.value

  tray.setTitle(count > 99 ? '99+' : String(count))
  tray.setToolTip(
    count === 1
      ? t('1 question waiting for you')
      : t('{count} questions waiting for you', { count }),
  )
  expiry = setTimeout(render, entry.expires - Date.now())
  expiry.unref?.()
}

function forgetSnapshots() {
  snapshots.clear()
  render()
}

/** Start at app readiness so locking before the first question is observed. */
export function installQuestionIndicator(): void {
  if (process.platform !== 'darwin' || started) return
  started = true
  locked = powerMonitor.getSystemIdleState(1) === 'locked'
  app.on('browser-window-focus', render)
  app.on('before-quit', forgetSnapshots)
  onMainLocaleChange(render)
  onAppIconApplied(() => tray?.setImage(icon()))
  authSession.subscribe((next, prev) => {
    if (accountOf(next) !== accountOf(prev)) forgetSnapshots()
  })
  powerMonitor.on('lock-screen', () => {
    locked = true
    forgetSnapshots()
  })
  powerMonitor.on('unlock-screen', () => {
    locked = false
  })
  powerMonitor.on('suspend', forgetSnapshots)
}

export function setQuestionIndicator(sender: WebContents, raw: unknown): void {
  if (process.platform !== 'darwin' || !isWorkspaceHost(sender)) return
  const value = parsePendingQuestionIndicator(raw)

  if (value && !locked && value.owner === accountOf(authSession.context())) {
    if (!watching.has(sender)) {
      watching.add(sender)
      const forget = () => {
        snapshots.delete(sender)
        render()
      }

      sender.on('did-navigate', forget)
      sender.on('render-process-gone', forget)
      sender.once('destroyed', forget)
    }
    snapshots.set(sender, { value, expires: Date.now() + SNAPSHOT_MS })
  } else snapshots.delete(sender)
  render()
}
