export class ControlBanner {
  private host?: HTMLElement
  private observer?: MutationObserver
  private shadow?: ShadowRoot
  private proof?: HTMLSpanElement
  private proofTimer?: ReturnType<typeof setTimeout>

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
    this.shadow = shadow
    this.observer = new MutationObserver(() => {
      if (
        !host.isConnected ||
        !host.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      )
        stop()
    })
    this.observer.observe(document, { subtree: true, childList: true, attributes: true })
  }

  prove(marker: string): boolean {
    if (!this.shadow || !this.visible() || !/^[\w-]{32}$/u.test(marker)) return false
    this.clearProof()
    const proof = document.createElement('span')

    proof.setAttribute('role', 'img')
    proof.setAttribute('aria-label', marker)
    proof.style.cssText =
      'position:absolute;display:block;width:1px;height:1px;pointer-events:none;'
    this.shadow.append(proof)
    this.proof = proof
    this.proofTimer = setTimeout(() => this.clearProof(), 2000)

    return true
  }

  private clearProof(): void {
    clearTimeout(this.proofTimer)
    this.proofTimer = undefined
    this.proof?.remove()
    this.proof = undefined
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
    this.clearProof()
    this.observer?.disconnect()
    this.host?.remove()
    this.observer = undefined
    this.host = undefined
    this.shadow = undefined
  }
}
