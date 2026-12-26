import type { BrowserStep } from './steps.ts'

export type PageEntry = {
  ref: string
  role: string
  name: string
  options?: string[]
  disabled?: boolean
  destination?: string
}
export type PageSnapshot = {
  entries: PageEntry[]
  documentId: string
  origin: string
  truncated: boolean
}
export type PageReply =
  { error: string } | PageSnapshot | { status: 'confirmed' | 'dispatched' | 'uncertain' }
export type PageRequest =
  { op: 'look'; revision: string } | { op: 'apply'; revision: string; step: BrowserStep }

/**
 * Runs in an isolated world in the main frame. A page cannot access the WeakMap,
 * override its DOM methods or choose refs. No page text is ever evaluated.
 * Each read replaces the previous handles. A reload destroys this world.
 */
export const pageProgram = (request: PageRequest) => String.raw`
((command) => {
  const stale = { error: 'Page or target changed. Use look again.' }
  const privatePage = { error: 'Private step. Use handoff and wait for explicit return.' }
  if (!/^https?:$/.test(location.protocol) || window !== window.top) return stale
  if (command.op === 'apply' && !globalThis.mexericaBrowser) return stale
  const state = globalThis.mexericaBrowser ??= {
    ids: new WeakMap(), next: 1, documentId: command.revision,
  }
  const visible = el => el instanceof HTMLElement && el.isConnected &&
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !el.closest('[inert], [hidden], [aria-hidden="true"]')
  const controls = 'input, textarea, select, [contenteditable], [role=textbox], [role=spinbutton]'
  const excluded = controls + ', option, script, style, template, noscript'
  const rawText = el => {
    if (!el || el.closest(excluded)) return ''
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let text = ''
    for (let node; text.length < 300 && (node = walk.nextNode());) {
      const parent = node.parentElement
      if (parent && !parent.closest(excluded) && visible(parent))
        text += ' ' + node.textContent.slice(0, 300).trim()
    }
    return text.trim()
  }
  const label = el => el.getAttribute('aria-label') ||
    (el.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => rawText(document.getElementById(id))).join(' ').trim() ||
    rawText(el.labels?.[0]) || el.placeholder || rawText(el)
  const protectedField = el => {
    const context = el.closest('fieldset, [role=group]')
    const words = [el.type, el.name, el.id, el.className, el.autocomplete, label(el),
      context?.getAttribute('aria-label'), rawText(context?.querySelector('legend'))].join(' ')
      .replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]/g, ' ')
    return el.closest('[data-otp], [data-input-otp]') ||
      /password|passcode|passphrase|one.?time|verification.?code|security.?code|auth.?code|login|username|\b(otp|mfa|2fa|pin|cc|cvv|cvc|csc|token|secret|senha|clave|código)\b|contrase[ñn]a|card.?number|credit.?card|debit.?card|cart[aã]o|tarjeta|api.?key|private.?key/i.test(words)
  }
  const optionName = option => (option?.label || option?.textContent || '').trim()
  const fields = Array.from(document.querySelectorAll(controls)).filter(visible)
  if (fields.length > 1000 || fields.some(protectedField) ||
      document.querySelector('iframe[src*="captcha" i], [data-sitekey]')) return privatePage
  const page = state.page
  // Compare values locally to catch an edited amount or recipient while approval
  // was open. Neither the values nor hidden inputs travel to the caller.
  if (command.op === 'apply') {
    if (!page || page.revision !== command.revision || page.url !== location.href || page.dirty ||
        page.observer.takeRecords().length || page.fields.some(([el, value, checked]) =>
          !el.isConnected || el.value !== value || el.checked !== checked)) return stale
    const step = command.step
    if (step.kind === 'scroll') {
      window.scrollBy({ top: step.deltaY, behavior: 'instant' })
      return { status: 'dispatched' }
    }
    const entry = page.refs.get(step.ref)
    const el = entry?.element
    if (!visible(el) || el.matches(':disabled, [aria-disabled=true]')) return stale
    const box = el.getBoundingClientRect()
    const x = box.left + box.width / 2, y = box.top + box.height / 2
    if (Math.abs(x - entry.x) > 1 || Math.abs(y - entry.y) > 1 ||
        !el.contains(document.elementFromPoint(x, y))) return stale
    if (entry.kind !== step.kind) return stale
    if (step.kind === 'click') {
      el.click()
      return { status: 'dispatched' }
    }
    if (step.kind === 'select') {
      const options = Array.from(el.options).filter(option => !option.matches(':disabled, [hidden]') &&
        optionName(option) === step.text)
      if (options.length !== 1) return stale
      el.selectedIndex = options[0].index
    } else {
      if (el.readOnly) return stale
      el.value = step.text
    }
    const expected = step.kind === 'select' ? optionName(el.selectedOptions[0]) : el.value
    const local = page.fields.find(([field]) => field === el)
    if (local) local[1] = el.value
    el.dispatchEvent(new Event('input', { bubbles: true }))
    if (!el.isConnected || el.value !== local?.[1]) return { status: 'uncertain' }
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return { status: expected === step.text && el.isConnected && el.value === local?.[1] ? 'confirmed' : 'uncertain' }
  }

  page?.observer.disconnect()
  const current = state.page = {
    url: location.href, revision: command.revision, dirty: false,
    fields: fields.map(el => [el, el.value, el.checked]), refs: new Map(),
    observer: new MutationObserver(() => { current.dirty = true; current.observer.disconnect() }),
  }
  current.observer.observe(document, { childList: true, attributes: true, characterData: true, subtree: true })
  const clean = text => {
    const plain = String(text).trim().replace(/\s+/g, ' ')
    if (current.fields.some(([el, value]) => !(el instanceof HTMLSelectElement) && typeof value === 'string' && value.length >= 4 && plain.includes(value))) return ''
    return plain.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 160)
  }
  const entries = []
  let size = 0, truncated = false
  const candidates = 'a[href], button, input, select, textarea, summary, [role=button], h1, h2, h3, h4, h5, h6, p, li, td, th, [role=status], [role=alert]'
  for (const el of document.querySelectorAll(candidates)) {
    if (!visible(el) || el.closest('[contenteditable], [role=textbox], [role=spinbutton]')) continue
    const box = el.getBoundingClientRect()
    if (!box.width || !box.height || box.bottom < 0 || box.top > innerHeight ||
        box.right < 0 || box.left > innerWidth) continue
    let role = 'text', kind = ''
    if (el.matches('a[href]')) {
      if (!/^https?:$/.test(el.protocol)) continue
      role = 'link'
      kind = 'click'
    } else if (el.matches('button, summary, [role=button], input[type=submit], input[type=button]')) {
      role = 'button'
      kind = 'click'
    } else if (el.matches('input[type=checkbox], input[type=radio]')) {
      role = el.type
      kind = 'click'
    } else if (el.matches('textarea, input:not([type]), input[type=text], input[type=search], input[type=url]')) {
      role = 'textbox'
      kind = 'fill'
    } else if (el.matches('select:not([multiple])')) {
      role = 'combobox'
      kind = 'select'
    } else if (el.matches(controls)) continue
    const name = clean(kind ? label(el) : rawText(el))
    if (!name) continue
    if (!state.ids.has(el)) state.ids.set(el, 'e' + state.next++)
    const ref = state.ids.get(el)
    const item = { ref, role, name }
    if (kind === 'select') item.options = Array.from(el.options).slice(0, 25)
      .filter(o => !o.matches(':disabled, [hidden]')).map(o => clean(optionName(o))).filter(Boolean)
    if (kind === 'click' && role === 'link') item.destination = el.origin
    if (kind && !el.matches(':disabled, [aria-disabled=true], [readonly]'))
      current.refs.set(ref, {
        element: el, kind, x: box.left + box.width / 2, y: box.top + box.height / 2,
      })
    else if (kind) item.disabled = true
    size += JSON.stringify(item).length
    if (entries.length >= 100 || size > 20000) { truncated = true; break }
    entries.push(item)
  }
  return { documentId: state.documentId, origin: location.origin, entries, truncated }
})(${JSON.stringify(request)})
`
