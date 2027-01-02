// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Style (Mexerica or Classic) is its own axis beside the light/dark mode, which it
// never changes. index.html applies the same key before the first paint.
export type AppStyle = 'mexerica' | 'classic'

export const STYLE_KEY = 'mexerica.style'
export const STYLE_ATTRIBUTE = 'data-mexerica-style'

export function readStyle(
  storage: Pick<Storage, 'getItem'> | undefined = globalThis.localStorage,
): AppStyle {
  try {
    return storage?.getItem(STYLE_KEY) === 'classic' ? 'classic' : 'mexerica'
  } catch {
    return 'mexerica'
  }
}

export function applyStyle(style: AppStyle, root: Element = document.documentElement): void {
  if (style === 'classic') root.setAttribute(STYLE_ATTRIBUTE, 'classic')
  else root.removeAttribute(STYLE_ATTRIBUTE)
}

/** Whether the choice was kept for the next start; it applies either way. */
export function saveStyle(
  style: AppStyle,
  storage: Pick<Storage, 'setItem' | 'removeItem'> | undefined = globalThis.localStorage,
): boolean {
  try {
    if (!storage) return false
    if (style === 'classic') storage.setItem(STYLE_KEY, 'classic')
    else storage.removeItem(STYLE_KEY)

    return true
  } catch {
    return false
  }
}
