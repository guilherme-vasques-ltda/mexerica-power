import type { BrowserWindow, Point, Rectangle } from 'electron'

/** The window keeps this width and only the pill moves inside it: moved together, they jump. */
const WIDTH = 400
/** What the shadow takes beside and under the bar. */
const HALO = 18
/** On its way to Stop the pointer crosses the empty part in less than this, and main may be busy. */
const STAY_MS = 100

type Size = { width: number; height: number }

const holds = ({ x, y, width, height }: Rectangle, at: Point) =>
  at.x >= x && at.x < x + width && at.y >= y && at.y < y + height

/**
 * On the Mac the window is wider than the bar drawn in the middle of it. Over the empty part the
 * mouse is for the app below, and a window of Electron takes it all or none. It takes it until the
 * pointer stays over the empty part, so a press on Stop never waits for main to give the mouse back.
 */
export function createBarRoom(win: BrowserWindow, cursor: () => Point, closed: () => boolean) {
  let content: Size | null = null
  let through: boolean | undefined
  let pressed = false
  let stays: ReturnType<typeof setTimeout> | undefined

  /** The bar on the screen. All of the window while its size is not known. */
  function seen(): Rectangle {
    const { x, y, width, height } = win.getBounds()
    const bar = content ?? { width, height }

    return { ...bar, x: x + Math.max(0, (width - bar.width) / 2), y }
  }

  function pass(next: boolean) {
    if (through === next || win.isDestroyed()) return
    through = next
    win.setIgnoreMouseEvents(next, { forward: true })
  }

  function look(at: Point) {
    clearTimeout(stays)
    if (closed()) pass(true)
    else if (holds(seen(), at) || !holds(win.getBounds(), at)) pass(false)
    else stays = setTimeout(() => pass(true), STAY_MS)
  }

  win.webContents.on('before-mouse-event', (_event, { type, modifiers, x, y }) => {
    // Stop closes the window with the button still down, and the page lets go of it on its way out.
    if (win.isDestroyed()) return
    pressed = type !== 'mouseUp' && (modifiers?.includes('leftbuttondown') ?? false)
    const now = win.getBounds()

    // The window follows a drag a little behind the pointer, and still has to hear of its end.
    if (pressed) clearTimeout(stays)
    else look(type === 'mouseLeave' ? cursor() : { x: now.x + x, y: now.y + y })
  })
  win.on('hide', () => {
    pressed = false
  })

  return {
    seen,
    /** The window for a bar of this size. */
    around(size: Size): Size {
      content = size

      return { width: Math.max(WIDTH, size.width + HALO * 2), height: size.height + HALO }
    },
    /** The bar or the window changed, and the pointer may not have moved. */
    changed() {
      if (!pressed && !win.isDestroyed()) look(cursor())
    },
  }
}
