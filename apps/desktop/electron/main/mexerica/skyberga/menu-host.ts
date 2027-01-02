// Ties the menu bar of the Mac, and the shortcut that opens Skyberga, to the session, the settings
// and the app's window. The window is what knows the team on screen, so it is the one that opens it.
import {
  effectiveQuickSettings,
  quickChange,
} from '../../../../src/mexerica/skyberga/quick-preferences.ts'
import { ASKED_IPC } from './host-wire.ts'
import { createMenuBar } from './menu-bar.ts'
import { planningSettings } from './session-owner.ts'

import type { BrowserWindow } from 'electron'
import type { createDesktopSession, PanelState } from './desktop-session.ts'
import type { Asked } from './host-wire.ts'
import type { SkybergaSettingsPatch } from './settings-wire.ts'

export type AppWindows = {
  /** The last one used, on the screen or not. */
  last: () => BrowserWindow | null
  show: () => BrowserWindow
}
type Options = {
  windows: AppWindows
  change: (patch: SkybergaSettingsPatch) => Promise<void>
  /** Gives the keyboard to the pill. */
  focus: () => void
}

/** As Electron writes the keys. */
export const acceleratorOf = (combo: string) =>
  combo.replace('mod', 'CommandOrControl').replace('ctrl', 'Control')

export function createMenuHost(
  core: NonNullable<ReturnType<typeof createDesktopSession>>,
  state: PanelState,
  { windows, change, focus }: Options,
) {
  const { account, active, controller, on, prefs, stop, values } = core
  const ai = planningSettings(active, () => prefs.planningPreference(account()))
  let asked: Asked | null = null
  /** The pill about to open was asked for here, so it opens ready to write. */
  let toWrite = false

  function wrote() {
    const was = toWrite

    toWrite = false

    return was
  }
  function ask(what: Asked) {
    asked = what
    const win = what === 'open' ? (windows.last() ?? windows.show()) : windows.show()

    win.webContents.mainFrame.send(ASKED_IPC, null)
  }
  function open() {
    if (controller.grant()) return focus()
    toWrite = true
    // On the screen before the window is even asked.
    state.ready?.show()
    ask('open')
  }
  const bar = createMenuBar(
    () => {
      if (!on() || !prefs.menuBar(account())) return null
      const context = active()

      return {
        state: controller.grant() ? (state.voice?.()?.state ?? 'ready') : null,
        shortcut: acceleratorOf(values().shortcuts.focusHud),
        listens: effectiveQuickSettings(values()).voiceContinuous,
        ai: context ? ai(context) : undefined,
      }
    },
    {
      open,
      stop,
      listen: (listens) =>
        void change({
          quick: quickChange(
            values().quick,
            listens ? { voiceLocal: true, voiceContinuous: true } : { voiceContinuous: false },
          ),
        }),
      ai: (planningPreference) => void change({ planningPreference }),
      settings: () => ask('settings'),
      hide: () => void change({ menuBar: false }),
      quit: () => void change({ enabled: false }),
    },
  )

  return {
    open,
    refresh: bar.refresh,
    dispose: bar.dispose,
    /** Said once, to the window that asks. */
    asked: () => {
      const what = asked

      asked = null

      return what
    },
    /** The pill is on the screen with its size. */
    opened: () => wrote() && focus(),
    /** Nothing opened, and the app's window is the one that says why. */
    refused: () => wrote() && windows.show(),
  }
}
