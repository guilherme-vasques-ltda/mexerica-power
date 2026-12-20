export class ControlBanner {
  private host?: HTMLElement
  private observer?: MutationObserver

  mount(stop: () => void): void {
    if (this.host?.isConnected) return
    const host = document.createElement('div')
    const shadow = host.attachShadow({ mode: 'closed' })
    const label = document.createElement('span')
    const button = document.createElement('button')

    host.style.cssText =
      'all: initial; position: fixed !important; top: 8px !important; right: 8px !important; z-index: 2147483647 !important;'
    label.textContent = 'Mexerica is controlling this tab'
    label.style.cssText = 'font: 14px system-ui; color: white; background: #2b211b; padding: 8px;'
    button.textContent = 'Stop'
    button.type = 'button'
    button.style.cssText =
      'font: 14px system-ui; color: #281304; background: #ffad68; padding: 8px; cursor: pointer;'
    button.addEventListener('click', (event) => {
      if (event.isTrusted) stop()
    })
    shadow.append(label, button)
    document.documentElement.append(host)
    this.host = host
    this.observer = new MutationObserver(() => {
      if (
        !host.isConnected ||
        !host.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        stop()
    })
    this.observer.observe(document, { subtree: true, childList: true, attributes: true })
  }

  contains(element: Element): boolean {
    return this.host?.isSameNode(element) === true
  }

  visible(): boolean {
    return Boolean(
      this.host?.isConnected &&
      this.host.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    )
  }

  release(): void {
    this.observer?.disconnect()
    this.host?.remove()
    this.observer = undefined
    this.host = undefined
  }
}
