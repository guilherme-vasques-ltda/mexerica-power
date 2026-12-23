/** The placeholders of pasted images still being read; they have no text of their own. */
export function pendingImageMarkers(el: HTMLElement | null): HTMLElement[] {
  return el ? Array.from(el.querySelectorAll<HTMLElement>('[data-pending-image]')) : []
}
