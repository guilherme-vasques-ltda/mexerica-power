// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Windows and X11 give places in physical pixels. Electron places its windows in scaled ones.
import { createRequire } from 'node:module'

import type { Point, Rectangle } from 'electron'

const windows = process.platform === 'win32'
const x11 = process.platform === 'linux' && !!process.versions.electron
const getScreen = () =>
  (createRequire(import.meta.url)('electron') as typeof import('electron')).screen

/** A place the helper or the driver gave, as Electron places its own windows. */
export function toElectron(place: Rectangle): Rectangle {
  if (windows) return getScreen().screenToDipRect(null, place)
  if (!x11) return place
  const screen = getScreen()
  const { x, y } = screen.screenToDipPoint(place)
  const end = screen.screenToDipPoint({ x: place.x + place.width, y: place.y + place.height })

  return { x, y, width: end.x - x, height: end.y - y }
}

/** A point of an Electron window, as the helper reads the screen. */
export const toScreen = (point: Point): Point =>
  windows || x11 ? getScreen().dipToScreenPoint(point) : point
