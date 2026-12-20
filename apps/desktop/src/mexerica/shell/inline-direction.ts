// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isRtlLocale, locale } from '../../i18n/index.ts'

/** Whether the app reads right to left; a language change reloads the window, so it is fixed. */
export const appIsRtl = isRtlLocale(locale)

/** How far a pointer is from the window's inline-start edge (the left edge, or the right one in RTL). */
export function fromInlineStart(clientX: number, rtl = appIsRtl, windowWidth = window.innerWidth) {
  return rtl ? windowWidth - clientX : clientX
}

/** A translateX that moves toward the inline-start edge by `distance` (a CSS length). */
export function towardInlineStart(distance: string, rtl = appIsRtl) {
  return rtl ? `translateX(${distance})` : `translateX(calc(-1 * ${distance}))`
}
