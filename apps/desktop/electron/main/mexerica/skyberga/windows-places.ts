// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Windows gives places in physical pixels, and Electron places its windows in scaled ones.
import { createRequire } from 'node:module'

import type { Point, Rectangle } from 'electron'

const windows = process.platform === 'win32'
const getScreen = () =>
  (createRequire(import.meta.url)('electron') as typeof import('electron')).screen

/** A place the helper or the driver gave, as Electron places its own windows. */
export const toElectron = (place: Rectangle): Rectangle =>
  windows ? getScreen().screenToDipRect(null, place) : place

/** A point of an Electron window, as the helper reads the screen. */
export const toScreen = (point: Point): Point =>
  windows ? getScreen().dipToScreenPoint(point) : point
