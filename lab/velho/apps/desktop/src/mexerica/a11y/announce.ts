// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
let region: HTMLElement | null = null

/** Says one short sentence to a screen reader, politely, without showing anything. */
export function announce(text: string): void {
  if (typeof document === 'undefined') return
  if (!region?.isConnected) {
    region = document.createElement('div')
    region.setAttribute('role', 'status')
    region.setAttribute('aria-live', 'polite')
    region.className = 'sr-only'
    document.body.append(region)
  }
  region.textContent = text
}
