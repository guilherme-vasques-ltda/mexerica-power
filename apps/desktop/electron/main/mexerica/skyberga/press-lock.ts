// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Which button a press really reaches. A press goes to the center of what was named, so a text
// inside a button, or a group drawn around one, presses the button.

type Box = { x: number; y: number; width: number; height: number }
export type Pressed = { role?: string; frame?: Box }

const BUTTONS = new Set(['button', 'menuitem', 'menubutton', 'popupbutton', 'splitbutton'])
const LINKS = new Set(['link', 'hyperlink'])
const PARTS = new Set(['statictext', 'text', 'image', 'group'])
const controlRole = (role = '') => role.replace(/^AX/i, '').replace(/\s+/g, '').toLowerCase()

export function purchaseLabelKind(role: string): 'button' | 'link' | null {
  const kind = controlRole(role)

  if (BUTTONS.has(kind)) return 'button'

  return LINKS.has(kind) || PARTS.has(kind) ? 'link' : null
}

const holds = ({ x, y, width, height }: Box, inner: Box) => {
  const left = inner.x + inner.width / 2
  const top = inner.y + inner.height / 2

  return left >= x && top >= y && left < x + width && top < y + height
}

/** The locks of the buttons of one window, read once. */
export function pressLocks<T extends Pressed, L>(
  parts: Iterable<T>,
  lockOf: (part: T) => L | null,
) {
  const locked = new Map<T, L>()

  for (const part of parts) {
    const role = controlRole(part.role)
    const lock = BUTTONS.has(role) || LINKS.has(role) ? lockOf(part) : null

    if (lock !== null) locked.set(part, lock)
  }

  return {
    /** From a button that has this part inside. */
    around: (parents: readonly T[]): L | null => {
      for (const parent of parents) {
        const lock = locked.get(parent)

        if (lock !== undefined) return lock
      }

      return null
    },
    /** Whether one of these is a button or a link, locked or not. */
    reached: (parts: readonly T[]) =>
      parts.some(
        ({ role }) => purchaseLabelKind(role ?? '') === 'button' || LINKS.has(controlRole(role)),
      ),
    /** From a button drawn where a click on this part lands. */
    under: ({ frame }: T): L | null => {
      if (frame)
        for (const [part, lock] of locked) if (part.frame && holds(part.frame, frame)) return lock

      return null
    },
  }
}
