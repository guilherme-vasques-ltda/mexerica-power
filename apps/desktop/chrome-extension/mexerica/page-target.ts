import { editable, protectedField, unsafeTarget, visible } from '../sensitive-fields.ts'

const SELECTOR =
  'button, a[href], input, textarea, select, summary, [role="button"], [role="option"], [role="link"], [role="checkbox"], [role="switch"], [role="radio"], [contenteditable="true"]'
const FIELD = 'input, textarea, select, [contenteditable], [role="textbox"], [role="spinbutton"]'
const MAX_NODES = 2000
const MAX_CONTROLS = 400

export type PageControl = {
  ref: string
  role: string
  name: string
  shown: string
  beside: string
  enabled: boolean
  on?: boolean
  options?: string[]
}
type Mark = { node: HTMLElement; identity: string }
export type PageAction =
  { kind: 'click' } | { kind: 'type'; value: string } | { kind: 'select'; index: number }

const words = (text: string) =>
  text
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ')
    .trim()
    .slice(0, 240)

function textOf(node: Element | null): string {
  if (!(node instanceof HTMLElement) || !visible(node) || node.closest(FIELD)) return ''
  const text = node.ownerDocument.createTreeWalker(node, 4)
  let all = ''

  for (let part = text.nextNode(); part && all.length < 240; part = text.nextNode()) {
    const parent = part.parentElement

    if (parent && !parent.closest(`${FIELD}, script, style, template`) && visible(parent))
      all += ` ${part.textContent?.slice(0, 240) ?? ''}`
  }

  return words(all)
}

function rendered(node: HTMLElement): HTMLElement | null {
  if (visible(node)) return node
  if (
    node instanceof HTMLInputElement &&
    (node.type === 'checkbox' || node.type === 'radio') &&
    !node.closest('[inert], [hidden], [aria-hidden="true"]')
  ) {
    const label = Array.from(node.labels ?? []).find((part) => visible(part))

    return label?.control === node ? label : null
  }

  return null
}

function hasSensitive(doc: Document): boolean {
  const fields = doc.querySelectorAll(FIELD)

  return (
    fields.length > MAX_NODES ||
    Array.from(fields).some((field) => {
      const hit = field instanceof HTMLElement && rendered(field)

      return hit !== false && hit !== null && protectedField(field, hit !== field)
    })
  )
}

function protectedDocument(doc: Document): boolean {
  let here = doc

  for (let depth = 0; depth < 10; depth++) {
    if (hasSensitive(here)) return true
    const window = here.defaultView

    if (!window) return true
    if (window === window.top) return false
    const frame = window.frameElement

    if (!frame) return true
    here = frame.ownerDocument
  }

  return true
}

function besideOf(node: HTMLElement, label: string): string {
  let box = node.parentElement

  for (let depth = 0; box && box !== node.ownerDocument.body && depth < 5; depth++) {
    if (box.querySelectorAll(SELECTOR).length !== 1 || box.querySelector(FIELD)) return ''
    const beside = words(textOf(box).replace(label, ''))

    if (beside) return beside
    box = box.parentElement
  }

  return ''
}

function controlOf(node: HTMLElement, ref: string): PageControl | null {
  const hit = rendered(node)

  if (!hit || (hit === node && unsafeTarget(node))) return null
  const field =
    node instanceof HTMLInputElement ||
    node instanceof HTMLTextAreaElement ||
    node instanceof HTMLSelectElement
  const label = field
    ? Array.from(node.labels ?? [])
        .map(textOf)
        .join(' ')
    : textOf(node)
  const linked = (node.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/u)
    .map((id) => textOf(node.ownerDocument.getElementById(id)))
    .join(' ')
  const shown = words(label)
  const name =
    words(linked) ||
    words(node.getAttribute('aria-label') ?? '') ||
    shown ||
    words(node.getAttribute('placeholder') ?? '')
  const checked =
    node instanceof HTMLInputElement && (node.type === 'checkbox' || node.type === 'radio')
      ? node.checked
      : undefined

  return {
    ref,
    role:
      node.getAttribute('role') || (node instanceof HTMLInputElement ? node.type : node.localName),
    name,
    shown,
    beside: besideOf(node, shown || name),
    enabled: !node.matches(':disabled') && !node.closest('[aria-disabled="true"]'),
    ...(checked !== undefined && { on: checked }),
    ...(node instanceof HTMLSelectElement && {
      options: Array.from(node.options, (option) => words(option.text)),
    }),
  }
}

function nodesIn(doc: Document) {
  const nodes = doc.querySelectorAll('*')
  // A frame, a custom element, and an open shadow root may all contain controls we did not read.
  const limited = Array.prototype.slice.call(nodes, 0, MAX_NODES) as Element[]
  const cut =
    nodes.length > MAX_NODES ||
    limited.some(
      (node) =>
        node.matches('iframe,frame,object,embed') ||
        node.shadowRoot ||
        node.localName.includes('-'),
    )

  return { nodes: limited, cut }
}

function reachable(hit: HTMLElement): boolean {
  const box = hit.getBoundingClientRect()
  let x = box.left + box.width / 2
  let y = box.top + box.height / 2
  let place: Element = hit

  for (let depth = 0; depth < 10; depth++) {
    const doc = place.ownerDocument
    const here = doc.elementFromPoint(x, y)
    const window = doc.defaultView

    if (!here || !place.contains(here) || !window) return false
    if (window === window.top) return true
    const frame = window.frameElement as HTMLElement | null

    if (!frame || !frame.matches('iframe,frame')) return false
    const outer = frame.getBoundingClientRect()

    if (
      Math.abs(outer.width - frame.offsetWidth) > 1 ||
      Math.abs(outer.height - frame.offsetHeight) > 1
    )
      return false
    x += outer.left + frame.clientLeft
    y += outer.top + frame.clientTop
    place = frame
  }

  return false
}

function identity(node: HTMLElement, control: PageControl): string {
  const form = node.closest('form')

  return JSON.stringify([
    control,
    node.getAttribute('href'),
    node.getAttribute('formaction'),
    form?.action,
    form?.method,
  ])
}

function apply(node: HTMLElement, hit: HTMLElement, action: PageAction): boolean {
  if (action.kind === 'click') {
    hit.click()

    return true
  }
  if (action.kind === 'type') {
    if (!editable(node) || action.value.length > 4000) return false
    if (node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) {
      node.value = action.value
    } else {
      node.textContent = action.value
    }
    node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))

    return true
  }
  if (!(node instanceof HTMLSelectElement) || node.multiple) return false
  const option = node.options[action.index]

  if (!option || option.disabled || option.closest('optgroup[disabled]')) return false
  node.selectedIndex = action.index
  node.dispatchEvent(new Event('input', { bubbles: true }))
  node.dispatchEvent(new Event('change', { bubbles: true }))

  return true
}

export function readPageTarget(doc: Document, exclude: (node: Element) => boolean) {
  if (protectedDocument(doc)) return null
  const listing = nodesIn(doc)
  const marks = new Map<string, Mark>()
  const controls: PageControl[] = []
  let cut = listing.cut

  for (const node of listing.nodes) {
    if (!(node instanceof HTMLElement) || !node.matches(SELECTOR) || exclude(node)) continue
    const control = controlOf(node, crypto.randomUUID())

    if (!control) continue
    if (controls.length >= MAX_CONTROLS) {
      cut = true
      break
    }
    marks.set(control.ref, { node, identity: identity(node, control) })
    controls.push(control)
  }
  const address = doc.URL

  return {
    controls,
    cut,
    attempt(ref: string, action: PageAction, current: () => boolean) {
      const mark = marks.get(ref)

      if (!mark || !current() || doc.URL !== address || doc.visibilityState !== 'visible')
        return 'stale'
      if (protectedDocument(doc)) return 'protected'
      const hit = rendered(mark.node)
      const now = controlOf(mark.node, ref)

      if (!hit || !now?.enabled || identity(mark.node, now) !== mark.identity || !reachable(hit))
        return 'stale'
      if (!current() || doc.URL !== address || doc.visibilityState !== 'visible') return 'stale'
      marks.delete(ref)

      return apply(mark.node, hit, action) ? 'unconfirmed' : 'unsupported'
    },
  }
}
