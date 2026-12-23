import {
  editable,
  redactor,
  REDACTED,
  sensitive,
  unsafeTarget,
  visible,
} from './sensitive-fields.ts'

import type { ChromeArguments, ChromeReply } from '../src/mexerica/chrome-agent/contract.ts'

const INTERACTIVE =
  'input, textarea, select, button, a[href], [role="button"], [role="textbox"], [role="spinbutton"], [contenteditable], summary'
const TEXT = 'h1, h2, h3, h4, h5, h6, p, li, dt, dd, td, th, legend'
const TEXT_EXCLUDED =
  'input, textarea, select, [contenteditable], [role="textbox"], [role="spinbutton"], script, style, noscript, template'

type Entry = {
  ref?: string
  role: string
  label?: string
  text?: string
  sensitive: boolean
  editable: boolean
}

export function readDocument(
  refs: Map<string, Element>,
  limit: number,
  excluded: (element: Element) => boolean,
): Entry[] {
  refs.clear()
  const clean = redactor(document)
  const entries: Entry[] = []

  for (const element of document.querySelectorAll(`${INTERACTIVE}, ${TEXT}`)) {
    if (entries.length >= limit) break
    if (excluded(element)) continue
    if (sensitive(element)) {
      entries.push({ role: 'textbox', sensitive: true, editable: false, text: REDACTED })
      continue
    }
    if (!visible(element)) continue
    const interactive = element.matches(INTERACTIVE)
    const role =
      element instanceof HTMLInputElement ||
      element instanceof HTMLTextAreaElement ||
      editable(element)
        ? 'textbox'
        : interactive
          ? 'action'
          : 'text'
    const text = readableText(element, clean)
    const rawLabel =
      interactive && (element.getAttribute('aria-label') ?? element.getAttribute('placeholder'))

    if (!interactive && !text) continue
    const ref = interactive && !unsafeTarget(element) ? crypto.randomUUID() : undefined

    if (ref) refs.set(ref, element)
    entries.push({
      ref,
      role,
      text,
      label: rawLabel ? clean(rawLabel) : undefined,
      sensitive: false,
      editable: Boolean(ref && editable(element)),
    })
  }

  return entries
}

function readableText(element: Element, clean: (value: string) => string): string | undefined {
  if (element.closest(TEXT_EXCLUDED)) return undefined
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  let result = ''

  for (let node = walker.nextNode(); node && result.length < 300; node = walker.nextNode()) {
    const parent = node.parentElement

    if (parent && !parent.closest(TEXT_EXCLUDED) && visible(parent))
      result += ` ${node.textContent?.trim().slice(0, 300) ?? ''}`
  }

  return result.trim() ? clean(result.trim()) : undefined
}

export function clickElement(element: Element): ChromeReply {
  if (!(element instanceof HTMLElement)) return { ok: false, code: 'STALE_ELEMENT' }
  if (unsafeTarget(element)) return { ok: false, code: 'SENSITIVE_FIELD' }
  element.click()

  return { ok: true }
}

export function typeInto(element: Element, args: ChromeArguments['chrome_type']): ChromeReply {
  if (unsafeTarget(element)) return { ok: false, code: 'SENSITIVE_FIELD' }
  if (!editable(element)) return { ok: false, code: 'STALE_ELEMENT' }
  if (
    !element.dispatchEvent(
      new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText' }),
    )
  )
    return { ok: false, code: 'ACCESS_DENIED' }
  if (unsafeTarget(element) || !editable(element)) return { ok: false, code: 'SENSITIVE_FIELD' }
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    const prototype =
      element instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : HTMLTextAreaElement.prototype

    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(
      element,
      (args.replace ? '' : element.value) + args.text,
    )
  } else {
    if (args.replace) element.textContent = ''
    element.append(document.createTextNode(args.text))
  }
  element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))

  return { ok: true }
}

const KEYS: Record<string, readonly [key: string, keyCode: number]> = {
  enter: ['Enter', 13],
  tab: ['Tab', 9],
  escape: ['Escape', 27],
  backspace: ['Backspace', 8],
  delete: ['Delete', 46],
  arrowleft: ['ArrowLeft', 37],
  arrowup: ['ArrowUp', 38],
  arrowright: ['ArrowRight', 39],
  arrowdown: ['ArrowDown', 40],
  home: ['Home', 36],
  end: ['End', 35],
  pageup: ['PageUp', 33],
  pagedown: ['PageDown', 34],
  space: [' ', 32],
}

export function pressKey(element: Element, args: ChromeArguments['chrome_press_key']): ChromeReply {
  if (unsafeTarget(element)) return { ok: false, code: 'SENSITIVE_FIELD' }
  const modifiers = new Set(args.modifiers)
  const [key, keyCode] = KEYS[args.key.toLowerCase()] ?? [args.key, 0]
  const init: KeyboardEventInit = {
    key,
    keyCode,
    bubbles: true,
    cancelable: true,
    altKey: modifiers.has('option'),
    ctrlKey: modifiers.has('control'),
    metaKey: modifiers.has('command'),
    shiftKey: modifiers.has('shift'),
  }

  if (editable(element) && document.activeElement !== element) {
    element.focus()
    getSelection()?.modify('move', 'forward', 'documentboundary')
  }
  const allowed = element.dispatchEvent(new KeyboardEvent('keydown', init))

  if (unsafeTarget(element)) return { ok: false, code: 'SENSITIVE_FIELD' }
  const reply: ChromeReply = allowed && !modifiers.size ? defaultAction(element, key) : { ok: true }

  element.dispatchEvent(new KeyboardEvent('keyup', init))

  return reply
}

/** Runs what the browser would do for a real key, since scripted keys have no default action. */
function defaultAction(element: Element, key: string): ChromeReply {
  if (
    (key === 'Enter' || key === ' ') &&
    element.matches('button, a[href], [role="button"], summary')
  )
    return clickElement(element)
  if (!editable(element)) return { ok: true }
  if (key === 'Enter' && element instanceof HTMLInputElement)
    return element.form ? submitForm(element.form) : { ok: true }
  if (document.activeElement !== element) return { ok: true }
  if (key === 'Enter' && element instanceof HTMLTextAreaElement)
    document.execCommand('insertText', false, '\n')
  else if (key === 'Enter') document.execCommand('insertParagraph')
  else if (key === 'Backspace') document.execCommand('delete')
  else if (key === 'Delete') document.execCommand('forwardDelete')
  else if (key.length === 1) document.execCommand('insertText', false, key)

  return { ok: true }
}

function submitForm(form: HTMLFormElement): ChromeReply {
  const fields = Array.from(form.elements)

  if (fields.some(sensitive)) return { ok: false, code: 'SENSITIVE_FIELD' }
  const button = fields.find(
    (field): field is HTMLButtonElement | HTMLInputElement =>
      (field instanceof HTMLButtonElement || field instanceof HTMLInputElement) &&
      field.type === 'submit',
  )

  if (button) return button.disabled ? { ok: true } : clickElement(button)
  if (fields.filter((field) => field instanceof HTMLInputElement && editable(field)).length === 1)
    form.requestSubmit()

  return { ok: true }
}
