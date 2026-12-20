// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type AnnotatorStrings = {
  hint: string
  capture: string
  cancel: string
  notePlaceholder: string
  logoSvg: string
}

/**
 * Self-contained visual annotation overlay injected in ISOLATED world.
 * Lets users pin up to 10 page elements (#1..#10), write notes, and capture cleanly.
 */
export function installMexericaAnnotator(strings: AnnotatorStrings): { installed: boolean } {
  const win = window as unknown as {
    __mexericaAnnotator?: {
      destroy: () => void
      setHiddenForCapture: (hidden: boolean) => void
      removePin: (index: number) => void
      setNote: (index: number, note: string) => void
      getSnapshot: () => unknown
    }
  }

  if (win.__mexericaAnnotator) {
    win.__mexericaAnnotator.destroy()
  }

  const MAX_PINS = 10
  const SENSITIVE_RE = /(pass(word|wd)?|secret|token|otp|totp|2fa|cvv|cvc|card|cpf|cnpj|pin\b)/i
  const STYLE_KEYS = [
    'color',
    'backgroundColor',
    'fontSize',
    'fontFamily',
    'display',
    'position',
    'padding',
    'margin',
    'borderRadius',
  ] as const

  type PinEntry = {
    index: number
    element: Element
    note: string
    tag: string
    id?: string
    role?: string
    accessibleName?: string
    dataTestId?: string
    selector: string
    text?: string
    outerHtmlSnippet?: string
    styles: Record<string, string>
  }

  const pins: PinEntry[] = []
  let activePinIndex: number | null = null
  let rafId = 0

  const host = document.createElement('div')

  host.id = '__mexerica_annotate_root__'
  host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;'
  const shadow = host.attachShadow({ mode: 'open' })

  const styleEl = document.createElement('style')

  styleEl.textContent = `
    * { box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .hover-box { position: fixed; border: 2px solid #F58A1F; background: rgba(245, 138, 31, 0.12); border-radius: 6px; pointer-events: none; transition: all 60ms ease-out; display: none; }
    .pin-box { position: fixed; border: 2px solid #F58A1F; background: rgba(245, 138, 31, 0.08); border-radius: 6px; pointer-events: none; }
    .pin-badge { position: fixed; width: 24px; height: 24px; border-radius: 999px; background: #F58A1F; color: #1B1511; font-weight: 800; font-size: 12px; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 8px rgba(0,0,0,0.45); pointer-events: auto; cursor: pointer; border: 2px solid #FFF8EE; transform: translate(-50%, -50%); }
    .bar { position: fixed; top: 14px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; background: #1B1511; color: #FFF8EE; padding: 8px 12px; border-radius: 999px; border: 1px solid rgba(245,138,31,0.45); box-shadow: 0 10px 30px rgba(0,0,0,0.45); pointer-events: auto; font-size: 13px; }
    .bar-hint { color: #D7C7B8; font-size: 12px; max-width: 280px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .btn { border: 0; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .btn-primary { background: #F58A1F; color: #1B1511; }
    .btn-primary:disabled { opacity: 0.45; cursor: not-allowed; }
    .btn-ghost { background: rgba(255,248,238,0.12); color: #FFF8EE; }
    .note-card { position: fixed; width: 250px; background: #1B1511; color: #FFF8EE; border: 1px solid rgba(245,138,31,0.5); border-radius: 12px; padding: 10px; box-shadow: 0 12px 32px rgba(0,0,0,0.5); pointer-events: auto; display: none; }
    .note-card textarea { width: 100%; min-height: 60px; resize: vertical; background: #2A1C14; color: #FFF8EE; border: 1px solid rgba(255,248,238,0.2); border-radius: 8px; padding: 6px 8px; font-size: 12px; margin-top: 6px; }
    .note-head { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 700; color: #F58A1F; }
    .note-del { background: transparent; border: 0; color: #FFA7AB; cursor: pointer; font-size: 11px; }
  `
  shadow.appendChild(styleEl)

  const hoverBox = document.createElement('div')

  hoverBox.className = 'hover-box'
  const pinsLayer = document.createElement('div')

  const bar = document.createElement('div')

  bar.className = 'bar'
  const logoWrap = document.createElement('span')

  logoWrap.innerHTML = strings.logoSvg
  const hintSpan = document.createElement('span')

  hintSpan.className = 'bar-hint'
  hintSpan.textContent = strings.hint
  const captureBtn = document.createElement('button')

  captureBtn.className = 'btn btn-primary'
  captureBtn.type = 'button'
  captureBtn.textContent = strings.capture
  captureBtn.disabled = true
  const cancelBtn = document.createElement('button')

  cancelBtn.className = 'btn btn-ghost'
  cancelBtn.type = 'button'
  cancelBtn.textContent = strings.cancel
  bar.append(logoWrap, hintSpan, captureBtn, cancelBtn)

  const noteCard = document.createElement('div')

  noteCard.className = 'note-card'
  const noteHead = document.createElement('div')

  noteHead.className = 'note-head'
  const noteLabel = document.createElement('span')
  const noteDel = document.createElement('button')

  noteDel.className = 'note-del'
  noteDel.type = 'button'
  noteDel.textContent = '×'
  noteHead.append(noteLabel, noteDel)
  const noteInput = document.createElement('textarea')

  noteInput.placeholder = strings.notePlaceholder
  noteCard.append(noteHead, noteInput)

  shadow.append(hoverBox, pinsLayer, bar, noteCard)
  document.documentElement.appendChild(host)

  function isSensitiveElement(el: Element): boolean {
    const tag = el.tagName.toLowerCase()

    if (tag === 'input') {
      const inp = el as HTMLInputElement

      if (inp.type === 'password' || inp.type === 'hidden') return true
      const combined = `${inp.autocomplete} ${inp.name} ${inp.id} ${inp.placeholder}`

      if (SENSITIVE_RE.test(combined)) return true
    }
    if (tag === 'textarea') {
      const ta = el as HTMLTextAreaElement

      if (SENSITIVE_RE.test(`${ta.name} ${ta.id} ${ta.placeholder}`)) return true
    }

    return false
  }

  function buildSelector(el: Element): string {
    if (el.id) return `#${CSS.escape(el.id)}`
    const tid = el.getAttribute('data-testid')

    if (tid) return `[data-testid="${tid.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`
    const parts: string[] = []
    let cur: Element | null = el

    while (cur && cur.nodeType === 1 && parts.length < 5) {
      let part = cur.tagName.toLowerCase()
      const parent: Element | null = cur.parentElement

      if (parent) {
        const siblings = Array.from(parent.children).filter((c) => c.tagName === cur!.tagName)

        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(cur) + 1})`
        }
      }
      parts.unshift(part)
      if (parent?.id) {
        parts.unshift(`#${CSS.escape(parent.id)}`)
        break
      }
      cur = parent
    }

    return parts.join(' > ')
  }

  function snapshotPins() {
    return {
      url: location.href,
      title: document.title || location.host,
      viewport: {
        width: window.innerWidth,
        height: window.innerHeight,
        dpr: window.devicePixelRatio || 1,
      },
      annotations: pins.map((pin) => {
        const r = pin.element.getBoundingClientRect()

        return {
          index: pin.index,
          note: pin.note,
          tag: pin.tag,
          ...(pin.id ? { id: pin.id } : {}),
          ...(pin.role ? { role: pin.role } : {}),
          ...(pin.accessibleName ? { accessibleName: pin.accessibleName } : {}),
          ...(pin.dataTestId ? { dataTestId: pin.dataTestId } : {}),
          selector: pin.selector,
          ...(pin.text ? { text: pin.text } : {}),
          ...(pin.outerHtmlSnippet ? { outerHtmlSnippet: pin.outerHtmlSnippet } : {}),
          rect: { x: r.left, y: r.top, width: r.width, height: r.height },
          styles: pin.styles,
        }
      }),
    }
  }

  function notifyPanel(type: string, extra?: Record<string, unknown>) {
    void chrome.runtime.sendMessage({
      __mexericaAnnotate: 1,
      type,
      snapshot: snapshotPins(),
      ...(extra ?? {}),
    })
  }

  function renderPins() {
    pinsLayer.replaceChildren()
    captureBtn.disabled = pins.length === 0
    captureBtn.textContent =
      pins.length > 0 ? `${strings.capture} (${pins.length})` : strings.capture

    for (const pin of pins) {
      const r = pin.element.getBoundingClientRect()
      const box = document.createElement('div')

      box.className = 'pin-box'
      box.style.left = `${r.left}px`
      box.style.top = `${r.top}px`
      box.style.width = `${r.width}px`
      box.style.height = `${r.height}px`

      const badge = document.createElement('button')

      badge.className = 'pin-badge'
      badge.type = 'button'
      badge.textContent = String(pin.index)
      badge.style.left = `${Math.max(14, r.left)}px`
      badge.style.top = `${Math.max(14, r.top)}px`
      badge.addEventListener('click', (ev) => {
        ev.stopPropagation()
        openNoteFor(pin.index)
      })
      pinsLayer.append(box, badge)
    }

    if (activePinIndex !== null) {
      const active = pins.find((p) => p.index === activePinIndex)

      if (!active) {
        noteCard.style.display = 'none'
      } else {
        const r = active.element.getBoundingClientRect()

        noteCard.style.display = 'block'
        noteCard.style.left = `${Math.min(window.innerWidth - 264, Math.max(12, r.left))}px`
        noteCard.style.top = `${Math.min(window.innerHeight - 130, Math.max(58, r.bottom + 8))}px`
        noteLabel.textContent = `#${active.index} <${active.tag}>`
        noteInput.value = active.note
      }
    }
  }

  function openNoteFor(index: number) {
    activePinIndex = index
    renderPins()
    noteInput.focus()
  }

  function scheduleRender() {
    if (rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      renderPins()
    })
  }

  function onMouseMove(ev: MouseEvent) {
    if (ev.composedPath().includes(host)) {
      hoverBox.style.display = 'none'

      return
    }
    const target = document.elementFromPoint(ev.clientX, ev.clientY)

    if (!target || target === document.documentElement || target === document.body) {
      hoverBox.style.display = 'none'

      return
    }
    const r = target.getBoundingClientRect()

    hoverBox.style.display = 'block'
    hoverBox.style.left = `${r.left}px`
    hoverBox.style.top = `${r.top}px`
    hoverBox.style.width = `${r.width}px`
    hoverBox.style.height = `${r.height}px`
  }

  function onClick(ev: MouseEvent) {
    if (ev.composedPath().includes(host)) return
    ev.preventDefault()
    ev.stopImmediatePropagation()
    if (pins.length >= MAX_PINS) return
    const target = document.elementFromPoint(ev.clientX, ev.clientY)

    if (!target) return
    const sensitive = isSensitiveElement(target)
    const computed = getComputedStyle(target)
    const styles: Record<string, string> = {}

    for (const k of STYLE_KEYS) {
      const val = computed[k]

      if (val) styles[k] = String(val).slice(0, 120)
    }
    const rawHtml = target.outerHTML.slice(0, 1200)
    const safeHtml = rawHtml
      .replace(/\bvalue\s*=\s*"[^"]*"/gi, 'value="[REDACTED]"')
      .replace(/\bvalue\s*=\s*'[^']*'/gi, "value='[REDACTED]'")
    const isFormInput = target.tagName === 'INPUT' || target.tagName === 'TEXTAREA'
    const text =
      sensitive || isFormInput
        ? undefined
        : (target.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 400)

    const pin: PinEntry = {
      index: pins.length + 1,
      element: target,
      note: '',
      tag: target.tagName.toLowerCase(),
      ...(target.id ? { id: target.id.slice(0, 160) } : {}),
      ...(target.getAttribute('role') ? { role: target.getAttribute('role')!.slice(0, 64) } : {}),
      ...(target.getAttribute('aria-label')
        ? { accessibleName: target.getAttribute('aria-label')!.slice(0, 240) }
        : {}),
      ...(target.getAttribute('data-testid')
        ? { dataTestId: target.getAttribute('data-testid')!.slice(0, 160) }
        : {}),
      selector: buildSelector(target),
      ...(text ? { text } : {}),
      outerHtmlSnippet: safeHtml,
      styles,
    }

    pins.push(pin)
    activePinIndex = pin.index
    renderPins()
    noteInput.focus()
    notifyPanel('pin-added', { x: ev.clientX, y: ev.clientY, index: pin.index })
  }

  function onKeyDown(ev: KeyboardEvent) {
    if (ev.key === 'Escape') {
      ev.preventDefault()
      destroy()
      notifyPanel('cancelled')
    }
  }

  noteInput.addEventListener('input', () => {
    const active = pins.find((p) => p.index === activePinIndex)

    if (!active) return
    active.note = noteInput.value.slice(0, 1000)
    notifyPanel('updated')
  })

  noteDel.addEventListener('click', () => {
    if (activePinIndex === null) return
    removePin(activePinIndex)
  })

  captureBtn.addEventListener('click', () => {
    notifyPanel('capture-requested')
  })

  cancelBtn.addEventListener('click', () => {
    destroy()
    notifyPanel('cancelled')
  })

  function removePin(index: number) {
    const pos = pins.findIndex((p) => p.index === index)

    if (pos < 0) return
    pins.splice(pos, 1)
    pins.forEach((p, i) => {
      p.index = i + 1
    })
    activePinIndex = null
    noteCard.style.display = 'none'
    renderPins()
    notifyPanel('updated')
  }

  function setNote(index: number, note: string) {
    const pin = pins.find((p) => p.index === index)

    if (!pin) return
    pin.note = note.slice(0, 1000)
    if (activePinIndex === index) noteInput.value = pin.note
    notifyPanel('updated')
  }

  function setHiddenForCapture(hidden: boolean) {
    host.style.visibility = hidden ? 'hidden' : 'visible'
  }

  function destroy() {
    window.removeEventListener('mousemove', onMouseMove, true)
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('scroll', scheduleRender, true)
    window.removeEventListener('resize', scheduleRender, true)
    if (rafId) cancelAnimationFrame(rafId)
    host.remove()
    delete win.__mexericaAnnotator
  }

  window.addEventListener('mousemove', onMouseMove, true)
  window.addEventListener('click', onClick, true)
  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('scroll', scheduleRender, true)
  window.addEventListener('resize', scheduleRender, true)

  win.__mexericaAnnotator = {
    destroy,
    setHiddenForCapture,
    removePin,
    setNote,
    getSnapshot: snapshotPins,
  }

  return { installed: true }
}
