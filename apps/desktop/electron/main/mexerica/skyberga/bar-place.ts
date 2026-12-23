// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Where the Skyberga bar sits: the top centre of the screen Skyberga works on, or the place the
// person dragged it to on that screen. Main moves the window; the page only reports the gesture.
import type { Point, Rectangle } from 'electron'

export type BarScreen = {
  bounds: Rectangle
  workArea: Rectangle
  internal: boolean
  label: string
}
/** The middle of the bar and its top edge, as fractions of the screen. */
export type BarSpot = { x: number; y: number }
export type BarMove = 'start' | 'move' | 'end' | 'home'
/** What the page draws around: the camera, and whether the bar hangs from the top edge. */
export type BarFrame = { notch: { width: number; height: number } | null; home: boolean }

const MARGIN = 8
/** Letting go this close to the top centre puts the bar back there. */
const SNAP = 28

type Size = { width: number; height: number }

/**
 * MacBook panels are 16:10, and the ones with a camera housing add a strip above that. The extra
 * height is the housing. A resolution that hides it is 16:10 again, so it has none to avoid.
 */
export function notchOf({ bounds, internal }: BarScreen, platform: NodeJS.Platform) {
  const height = Math.round(bounds.height - (bounds.width * 10) / 16)

  return platform === 'darwin' && internal && height >= 20 && height <= 60
    ? { width: Math.ceil(bounds.width * 0.135), height }
    : null
}

/** Names a screen across restarts: the system may give the same monitor a new id. */
export const screenKey = ({ bounds, internal, label }: BarScreen) =>
  `${internal ? 'internal' : label}|${String(bounds.width)}x${String(bounds.height)}`

const clamp = (value: number, low: number, high: number) =>
  Math.round(Math.max(low, Math.min(value, Math.max(low, high))))

/** On the Mac the bar lies over the menu bar. Elsewhere it starts where the work area does. */
const topOf = ({ bounds, workArea }: BarScreen, platform: NodeJS.Platform) =>
  platform === 'darwin' ? bounds.y : workArea.y

export function placeBar(
  size: Size,
  screen: BarScreen,
  spot: BarSpot | null,
  platform: NodeJS.Platform,
): Rectangle {
  const { bounds, workArea } = screen
  const top = topOf(screen, platform)
  const bottom = workArea.y + workArea.height
  const width = Math.min(Math.ceil(size.width), workArea.width - MARGIN * 2)
  const height = Math.min(Math.ceil(size.height), bottom - top - MARGIN)
  const middle = bounds.x + bounds.width * (spot?.x ?? 0.5)

  return {
    x: clamp(middle - width / 2, workArea.x, workArea.x + workArea.width - width),
    y: spot ? clamp(bounds.y + bounds.height * spot.y, top, bottom - height) : top,
    width,
    height,
  }
}

const overlap = (a: Rectangle, b: Rectangle) =>
  Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
const holds = ({ x, y, width, height }: Rectangle, point: Point) =>
  point.x >= x && point.x < x + width && point.y >= y && point.y < y + height

export type BarPlaceOptions = {
  screens: () => BarScreen[]
  cursor: () => Point
  spots: { get: (key: string) => BarSpot | null; set: (key: string, spot: BarSpot | null) => void }
  platform: NodeJS.Platform
}

export function createBarPlace(
  win: { getBounds: () => Rectangle; setBounds: (bounds: Rectangle) => void },
  { screens, cursor, spots, platform }: BarPlaceOptions,
) {
  let key: string | null = null
  let size: Size | null = null
  let grip: Point | null = null

  /** The screen in use, or a visible one when that monitor is gone. */
  function current(): BarScreen | null {
    const all = screens()
    const found = all.find((screen) => screenKey(screen) === key)

    if (found) return found
    const next = all.find(({ bounds }) => holds(bounds, cursor())) ?? all[0] ?? null

    key = next && screenKey(next)

    return next
  }

  function put(next: Rectangle) {
    const now = win.getBounds()

    if (
      now.x === next.x &&
      now.y === next.y &&
      now.width === next.width &&
      now.height === next.height
    )
      return false
    win.setBounds(next)

    return true
  }

  function place() {
    const screen = current()

    return screen && size && !grip
      ? put(placeBar(size, screen, spots.get(screenKey(screen)), platform))
      : false
  }

  function drop(screen: BarScreen) {
    const now = win.getBounds()
    const { bounds } = screen
    const middle = now.x + now.width / 2
    const home =
      Math.abs(middle - (bounds.x + bounds.width / 2)) <= SNAP &&
      now.y - topOf(screen, platform) <= SNAP

    key = screenKey(screen)
    spots.set(
      key,
      home
        ? null
        : { x: (middle - bounds.x) / bounds.width, y: (now.y - bounds.y) / bounds.height },
    )
  }

  return {
    /** Each of these answers whether the window moved. */
    resize(next: Size) {
      size = next

      return place()
    },
    /** Goes to the screen where the work is. */
    follow(target: Rectangle) {
      if (grip) return false
      const best = screens()
        .map((screen) => ({ screen, area: overlap(screen.bounds, target) }))
        .sort((a, b) => b.area - a.area)[0]

      if (!best?.area || screenKey(best.screen) === key) return false
      key = screenKey(best.screen)

      return place()
    },
    /** A monitor came, went or changed. */
    refresh: place,
    move(step: BarMove) {
      const screen = current()

      if (!screen) return false
      if (step === 'home') {
        grip = null
        spots.set(screenKey(screen), null)

        return place()
      }
      const point = cursor()
      const now = win.getBounds()

      if (step === 'start') {
        grip = { x: point.x - now.x, y: point.y - now.y }

        return false
      }
      if (!grip) return false
      const moved = put({ ...now, x: point.x - grip.x, y: point.y - grip.y })

      if (step === 'move') return moved
      grip = null
      drop(screens().find(({ bounds }) => holds(bounds, point)) ?? screen)

      return place() || moved
    },
    frame(): BarFrame {
      const screen = current()
      const home = screen !== null && spots.get(screenKey(screen)) === null

      return { notch: home ? notchOf(screen, platform) : null, home }
    },
  }
}
