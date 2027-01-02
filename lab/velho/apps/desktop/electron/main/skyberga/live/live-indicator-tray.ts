// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import * as electron from 'electron'

import { activeLocaleCode } from '../../i18n.ts'

import { liveIndicator } from './live-indicator.ts'

import type {
  LiveCommandReply,
  LiveSnapshot,
} from '../../../../../../packages/skyberga/src/v1.4.ts'

type Live = {
  subscribe(listener: (snapshot: LiveSnapshot) => void): () => void
  snapshot(): LiveSnapshot | null
  command(command: unknown): Promise<LiveCommandReply>
}

/**
 * A menu bar item on the Mac while Live sends the microphone or the screen, with Stop, so it is
 * seen when the bar, which shows the same, is not on the screen. Locking the screen or putting the Mac to sleep stops Live too.
 */
export function installLiveIndicator(
  live: Live,
  locale = activeLocaleCode,
  barShown: () => boolean = () => false,
) {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return () => {}
  let tray: electron.Tray | null = null
  let shown = ''
  const stop = () => {
    const snapshot = live.snapshot()

    if (snapshot?.config)
      void live.command({
        sessionId: snapshot.sessionId,
        generation: snapshot.generation,
        type: 'stopLive',
      })
  }
  const render = (snapshot: LiveSnapshot) => {
    if (process.platform === 'win32') {
      if (snapshot.broadcast.active && !barShown()) stop()

      return
    }
    const view = barShown() ? null : liveIndicator(snapshot, locale())

    if (!view) {
      tray?.destroy()
      tray = null
      shown = ''

      return
    }
    tray ??= new electron.Tray(electron.nativeImage.createEmpty())
    tray.setTitle(view.title)
    tray.setToolTip(view.sending)
    const menu = JSON.stringify(view)

    if (menu === shown) return
    shown = menu
    tray.setContextMenu(
      electron.Menu.buildFromTemplate([
        { label: view.sending, enabled: false },
        ...(view.meter ? [{ label: view.meter, enabled: false }] : []),
        { type: 'separator' },
        { label: view.stop, click: stop },
      ]),
    )
  }
  const off = live.subscribe(render)
  const power = electron.powerMonitor

  power.on('lock-screen', stop)
  power.on('suspend', stop)

  return () => {
    off()
    power.off('lock-screen', stop)
    power.off('suspend', stop)
    tray?.destroy()
    tray = null
  }
}
