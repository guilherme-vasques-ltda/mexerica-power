// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { screen } from 'electron'
import { ordinaryOrigin } from './browser-page.ts'
import { createDriverPointPinLocator, createDriverWindowObserver } from './driver-window.ts'
import { stepWindow } from './surface-look.ts'
import { readWindowsHeadings } from './windows-headings.ts'
import { toElectron } from './windows-places.ts'

import type { WindowAddress } from './safety-gate.ts'
import type { Sample, probeSurface, sharedLook } from './surface-look.ts'

export type DriverRead = Parameters<typeof createDriverWindowObserver>[0]

export function driverReading(
  executable: string,
  read: DriverRead,
  probe: ReturnType<typeof probeSurface>,
  surface: ReturnType<typeof sharedLook>,
) {
  const describe = (target: WindowAddress, live: Sample | null) => {
    if (!live || live.windowId !== target.windowId || live.appPid !== target.appPid) return null
    const display = screen.getDisplayMatching(toElectron(live.windowFrame))

    return {
      ...live,
      site: ordinaryOrigin(live.pages),
      frontmost: true,
      surfaceIdentity: live.identity,
      displayId: String(display.id),
      scale: display.scaleFactor,
    }
  }
  const metadata = (target: WindowAddress, seen = surface()) => describe(target, seen)
  const snapshot = createDriverWindowObserver(
    read,
    async (intent, signal) =>
      describe(intent.target, await stepWindow(intent, probe, surface, signal)),
    undefined,
    process.platform === 'win32'
      ? (target, expected, signal) => readWindowsHeadings(executable, target, expected, signal)
      : undefined,
  )
  const locate = createDriverPointPinLocator(
    read,
    async (target, signal) => describe(target, await probe.read(signal)),
    () => screen.getCursorScreenPoint(),
  )

  return { metadata, snapshot, locate }
}
