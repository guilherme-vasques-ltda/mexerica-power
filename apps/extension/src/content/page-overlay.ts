// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

export type PageOverlayCommand =
  | {
      mode: 'working'
      label: string
      stopText: string
      logoSvg: string
    }
  | {
      mode: 'approval'
      callId: string
      title: string
      detail: string
      approveText: string
      declineText: string
      logoSvg: string
    }
  | {
      mode: 'handoff'
      callId: string
      title: string
      message: string
      continueText: string
      stopText: string
      logoSvg: string
    }
  | { mode: 'cursor'; x: number; y: number; press?: boolean }
  | { mode: 'clear' }

/**
 * Self-contained top-layer notch (`popover="manual"` + closed Shadow DOM),
 * tangerine edge glow, visual cursor, and `isTrusted` Stop/Approve/Continue buttons.
 */
export function applyMexericaPageOverlay(cmd: PageOverlayCommand): void {
  const g = window as unknown as {
    __mexericaOverlay?: {
      host: HTMLDivElement
      glow: HTMLDivElement
      cursor: HTMLDivElement
      shadow: ShadowRoot
      observer: MutationObserver
      destroy: () => void
    }
  }

  if (cmd.mode === 'clear') {
    g.__mexericaOverlay?.destroy()

    return
  }

  if (!g.__mexericaOverlay) {
    const glow = document.createElement('div')

    glow.style.cssText =
      'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483645;box-shadow:inset 0 0 0 3px rgba(245,138,31,0.85),inset 0 0 28px rgba(245,138,31,0.28);transition:opacity 160ms ease;'

    const cursor = document.createElement('div')

    cursor.style.cssText =
      'all:initial;position:fixed;width:20px;height:20px;border-radius:999px;background:rgba(245,138,31,0.92);border:2px solid #FFF8EE;box-shadow:0 4px 12px rgba(0,0,0,0.45);pointer-events:none;z-index:2147483646;transform:translate(-50%,-50%) scale(1);transition:left 120ms ease,top 120ms ease,transform 100ms ease;display:none;'

    const host = document.createElement('div')

    host.setAttribute('popover', 'manual')
    host.setAttribute('data-mexerica-overlay', '')
    host.style.cssText =
      'all:initial;position:fixed;top:12px;left:50%;transform:translateX(-50%);margin:0;padding:0;border:0;background:transparent;overflow:visible;z-index:2147483647;'
    const shadow = host.attachShadow({ mode: 'closed' })

    document.documentElement.append(glow, cursor, host)
    try {
      ;(host as unknown as { showPopover?: () => void }).showPopover?.()
    } catch {
      // Fallback for environments without Popover API.
    }

    let healCount = 0
    let healReset = Date.now()
    const observer = new MutationObserver(() => {
      const now = Date.now()

      if (now - healReset > 1000) {
        healReset = now
        healCount = 0
      }
      if (healCount >= 8) return
      if (!host.isConnected) {
        healCount++
        document.documentElement.appendChild(host)
        try {
          ;(host as unknown as { showPopover?: () => void }).showPopover?.()
        } catch {
          // Ignore popover re-show errors.
        }
      }
    })

    observer.observe(document.documentElement, { childList: true })

    g.__mexericaOverlay = {
      host,
      glow,
      cursor,
      shadow,
      observer,
      destroy: () => {
        observer.disconnect()
        host.remove()
        glow.remove()
        cursor.remove()
        delete g.__mexericaOverlay
      },
    }
  }

  const state = g.__mexericaOverlay

  if (cmd.mode === 'cursor') {
    state.cursor.style.display = 'block'
    state.cursor.style.left = `${cmd.x}px`
    state.cursor.style.top = `${cmd.y}px`
    state.cursor.style.transform = cmd.press
      ? 'translate(-50%,-50%) scale(0.75)'
      : 'translate(-50%,-50%) scale(1)'

    return
  }

  const style = document.createElement('style')

  style.textContent = `
    * { box-sizing: border-box; font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; }
    .notch { display: flex; align-items: center; gap: 10px; background: #1B1511; color: #FFF8EE; padding: 8px 14px; border-radius: 999px; border: 1px solid rgba(245,138,31,0.55); box-shadow: 0 12px 32px rgba(0,0,0,0.48); font-size: 13px; max-width: 520px; }
    .card { display: flex; flex-direction: column; gap: 8px; background: #1B1511; color: #FFF8EE; padding: 12px 14px; border-radius: 16px; border: 1px solid rgba(245,138,31,0.65); box-shadow: 0 16px 38px rgba(0,0,0,0.55); font-size: 13px; width: 340px; max-width: 92vw; }
    .head { display: flex; align-items: center; gap: 8px; font-weight: 700; color: #FFF8EE; }
    .detail { color: #D7C7B8; font-size: 12px; line-height: 1.4; word-break: break-word; }
    .actions { display: flex; gap: 8px; justify-content: flex-end; }
    .dot { width: 8px; height: 8px; border-radius: 999px; background: #F58A1F; box-shadow: 0 0 8px #F58A1F; flex-shrink: 0; }
    .label { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 300px; font-weight: 600; }
    .btn { border: 0; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 700; cursor: pointer; }
    .btn-primary { background: #F58A1F; color: #1B1511; }
    .btn-stop { background: rgba(255,167,171,0.18); color: #FFA7AB; border: 1px solid rgba(255,167,171,0.35); }
    .btn-ghost { background: rgba(255,248,238,0.12); color: #FFF8EE; }
  `

  const wrap = document.createElement('div')

  if (cmd.mode === 'working') {
    wrap.className = 'notch'
    const logo = document.createElement('span')

    logo.innerHTML = cmd.logoSvg
    const dot = document.createElement('span')

    dot.className = 'dot'
    const lbl = document.createElement('span')

    lbl.className = 'label'
    lbl.textContent = cmd.label
    const stopBtn = document.createElement('button')

    stopBtn.className = 'btn btn-stop'
    stopBtn.type = 'button'
    stopBtn.textContent = cmd.stopText
    stopBtn.addEventListener('click', (ev) => {
      if (!ev.isTrusted) return
      void chrome.runtime.sendMessage({ __mexericaOverlay: 1, type: 'stop' })
    })
    wrap.append(logo, dot, lbl, stopBtn)
  } else if (cmd.mode === 'approval') {
    wrap.className = 'card'
    const head = document.createElement('div')

    head.className = 'head'
    const logo = document.createElement('span')

    logo.innerHTML = cmd.logoSvg
    const title = document.createElement('span')

    title.textContent = cmd.title
    head.append(logo, title)
    const detail = document.createElement('div')

    detail.className = 'detail'
    detail.textContent = cmd.detail
    const actions = document.createElement('div')

    actions.className = 'actions'
    const decline = document.createElement('button')

    decline.className = 'btn btn-ghost'
    decline.type = 'button'
    decline.textContent = cmd.declineText
    decline.addEventListener('click', (ev) => {
      if (!ev.isTrusted) return
      void chrome.runtime.sendMessage({
        __mexericaOverlay: 1,
        type: 'approval',
        callId: cmd.callId,
        approved: false,
      })
    })
    // The second click of a double click on the card before lands here, on a step not read yet.
    const shownAt = performance.now()
    const approve = document.createElement('button')

    approve.className = 'btn btn-primary'
    approve.type = 'button'
    approve.textContent = cmd.approveText
    approve.addEventListener('click', (ev) => {
      if (!ev.isTrusted || performance.now() - shownAt < 500) return
      void chrome.runtime.sendMessage({
        __mexericaOverlay: 1,
        type: 'approval',
        callId: cmd.callId,
        approved: true,
      })
    })
    actions.append(decline, approve)
    wrap.append(head, detail, actions)
  } else if (cmd.mode === 'handoff') {
    wrap.className = 'card'
    const head = document.createElement('div')

    head.className = 'head'
    const logo = document.createElement('span')

    logo.innerHTML = cmd.logoSvg
    const title = document.createElement('span')

    title.textContent = cmd.title
    head.append(logo, title)
    const detail = document.createElement('div')

    detail.className = 'detail'
    detail.textContent = cmd.message
    const actions = document.createElement('div')

    actions.className = 'actions'
    const stop = document.createElement('button')

    stop.className = 'btn btn-stop'
    stop.type = 'button'
    stop.textContent = cmd.stopText
    stop.addEventListener('click', (ev) => {
      if (!ev.isTrusted) return
      void chrome.runtime.sendMessage({ __mexericaOverlay: 1, type: 'stop' })
    })
    const cont = document.createElement('button')

    cont.className = 'btn btn-primary'
    cont.type = 'button'
    cont.textContent = cmd.continueText
    cont.addEventListener('click', (ev) => {
      if (!ev.isTrusted) return
      void chrome.runtime.sendMessage({
        __mexericaOverlay: 1,
        type: 'handoff-continue',
        callId: cmd.callId,
      })
    })
    actions.append(stop, cont)
    wrap.append(head, detail, actions)
  }

  state.shadow.replaceChildren(style, wrap)
}
