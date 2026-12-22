// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// This computer's own screen (mac-screen.ts) as the app wires it: the tunnel's deps
// and the notice shown while a phone has control.

import { app, systemPreferences } from 'electron'

import { t } from '../i18n.ts'

import { chromeBridge, foregroundInputAllowed } from '../mexerica/chrome-agent/controller.ts'
import { registerBrowserAccess } from '../../mexerica/cua-policy.ts'
import { openNotice } from '../../mexerica/notice-gate.ts'

import { createDockTerminalStream } from '../../agent/dock-terminal.ts'
import {
  announceStopMarks,
  browsersAllowed,
  computerAccessAllows,
  computerStopMarks,
  computerUsePaused,
  humanTookScreen,
  onComputerAccessRevoked,
  OWN_COMPUTER_ACCESS,
  readComputerAccess,
  readComputerPreferences,
  seedComputerAccess,
  withComputerAccessRequest,
} from './computer-access.ts'
import { localToolStreams } from './cua-stream.ts'
import { MacPidInput, macPidBinary } from './mac-pid-input.ts'
import { enableMacScreen, macScreenDeps, screenHost } from './mac-screen.ts'

import type { LocalRuntimeTunnelStatus } from './tunnel-protocol.ts'

/** Whoever sits at this computer sees when their phone takes it over. */
function announceControl(human: boolean): void {
  if (!human) return
  openNotice('security', {
    title: t('This computer is controlled from your phone'),
    body: t(
      'Nuphos on your phone took over this screen. It stops when the phone hands it back or closes the desktop.',
    ),
  })?.show()
}

/** macOS's own prompt, with a button to Settings: without Accessibility the host does not start. */
export function askAccessibility(): void {
  systemPreferences.isTrustedAccessibilityClient(true)
}

/**
 * The human hold on this computer (MEP-393): true while a person has taken
 * the screen from their phone. While held, the bot pauses — every gated call
 * is refused on the Mac until the person hands the screen back.
 */
export const humanHoldsScreen = { current: false }

/** The Mac-side standing-access check (MEP-393), shared by the tool streams. */
export function computerGate(dataDir: string) {
  return (kind: 'screen' | 'apps' | 'terminal', chat = false): boolean =>
    computerAccessAllows(readComputerAccess(dataDir), kind, humanHoldsScreen.current, chat)
}

/** No deps where there is no screen to hand over. `changed` runs when the screen changes hands. */
export function macScreenApp(dataDir: string, bundleRoot: () => string, changed: () => void) {
  // Mexerica (MEP-1241): the person's own computer starts free; a saved choice is kept.
  seedComputerAccess(dataDir, OWN_COMPUTER_ACCESS)
  registerBrowserAccess(() => browsersAllowed(dataDir))
  const pool = enableMacScreen(dataDir, changed)
  const handOver = (human: boolean) => {
    humanHoldsScreen.current = human
    if (human) humanTookScreen(dataDir)
    announceControl(human)
  }
  const mac = new MacPidInput(() => macPidBinary(bundleRoot()), foregroundInputAllowed)
  const binary = () => screenHost(bundleRoot())
  // Only macOS asks for Accessibility; X11 needs nothing granted.
  const ask = process.platform === 'darwin' ? askAccessibility : undefined

  const accessDeps = (
    tunnel: {
      status: () => LocalRuntimeTunnelStatus
      instances?: (request: unknown) => Promise<unknown>
    },
    changedAccess: () => void,
  ) => {
    announceStopMarks(dataDir, changedAccess)
    void mac
      .refresh()
      .then((supported) => {
        if (supported) changed()
      })
      .catch(() => {})

    return {
      instances: withComputerAccessRequest(tunnel.instances, dataDir, changedAccess),
      status: () => ({
        ...tunnel.status(),
        computerAccess: readComputerAccess(dataDir),
        stopMarks: computerStopMarks(dataDir),
        computerPaused: computerUsePaused(dataDir),
        computerPreferences: readComputerPreferences(dataDir),
        ...(process.platform === 'linux' ? { localCua: Boolean(chromeBridge.session) } : {}),
        chromeProfileV1: Boolean(chromeBridge.session),
        macPidInputV1: mac.available(),
      }),
      ...localToolStreams(
        bundleRoot(),
        ask,
        process.platform,
        computerGate(dataDir),
        (chat: boolean) => computerGate(dataDir)('terminal', chat),
        { chrome: chromeBridge, mac },
        (listener) => onComputerAccessRevoked(dataDir, listener),
        (kind) => computerStopMarks(dataDir)[kind],
        () => computerUsePaused(dataDir),
      ),
      connectTerminal: () =>
        createDockTerminalStream(
          (chat: boolean) => computerGate(dataDir)('terminal', chat),
          () => computerStopMarks(dataDir).terminal,
          () => computerUsePaused(dataDir),
        ),
    }
  }

  return {
    accessDeps,
    deps: (
      status: () => LocalRuntimeTunnelStatus,
      /** The account signed in here: the only one whose phone may open the screen. */
      owner: () => string | null,
      instances?: (request: unknown) => Promise<unknown>,
    ) =>
      pool
        ? macScreenDeps(
            pool,
            status,
            {
              binary,
              handOver,
              owner,
              ask,
              privatePilot:
                app.getName() === 'Mexerica Piloto Privado' ||
                app.getPath('exe').includes('/Mexerica Piloto Privado.app/Contents/MacOS/'),
            },
            instances,
          )
        : {},
  }
}
