// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isRtlLocale, locale } from '../../i18n/index.ts'

/** Whether the app reads right to left; a language change reloads the window, so it is fixed. */
export const appIsRtl = isRtlLocale(locale)

/** How far a pointer is from the window's inline-start edge (the left edge, or the right one in RTL). */
export function fromInlineStart(clientX: number, rtl = appIsRtl, windowWidth = window.innerWidth) {
  return rtl ? windowWidth - clientX : clientX
}

/** A translateX that moves an element its own width plus `extraPx` toward the inline-start edge. */
export function towardInlineStart(extraPx: number, rtl = appIsRtl) {
  return rtl
    ? `translateX(calc(100% + ${String(extraPx)}px))`
    : `translateX(calc(-100% - ${String(extraPx)}px))`
}
