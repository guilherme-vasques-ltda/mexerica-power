const PROTECTED = [
  /password|passcode|passphrase|one.?time|verification.?code|security.?code|auth(?:entication)?.?code/i,
  /\botp\b|\bmfa\b|\b2fa\b|\bpin\b|secret/i,
  /cc[-_ ]|credit.?card|debit.?card|card.?number|card.?exp|expiration/i,
  /\btoken\b|senha|contrase[ñn]a|\bclave\b/i,
  /\bc[oó]digo\b|verifica(?:ç[aã]o|ci[oó]n)|segredo|secreto/i,
  /\b(?:cart[aã]o|tarjeta|validade|vencimento|vencimiento|caducidad)\b|(?:chave|llave).?privad[ao]/i,
  /\bcvv\b|\bcvc\b|\bcsc\b|private.?key|api.?key|(?:api|access|auth|refresh).?token/i,
]
const PUBLIC_CODE_LABEL = /\bc[oó]digo\s+(?:del?\s+)?(?:postal|cep|cup[oó][mn]|produc?to)\b/gi

const isProtected = (text: string): boolean => {
  const words = text
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]/g, ' ')
    .replace(PUBLIC_CODE_LABEL, ' ')

  return PROTECTED.some((pattern) => pattern.test(words))
}
const HTML_FIELDS =
  'input, textarea, select, [contenteditable], [role="textbox"], [role="spinbutton"]'
const GROUPS = '[role="group"], fieldset, [data-otp], [data-input-otp]'
const characters = new Intl.Segmenter()

export const REDACTED = '[REDACTED]'

function attributes(element: Element): string {
  return [
    'autocomplete',
    'name',
    'id',
    'class',
    'aria-label',
    'placeholder',
    'data-otp',
    'data-input-otp',
  ]
    .map((key) => element.getAttribute(key) ?? '')
    .join(' ')
}

function labels(element: Element): string {
  const direct =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement
      ? Array.from(element.labels ?? [])
      : []
  const referenced = (element.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => element.ownerDocument.getElementById(id))

  return [...direct, ...referenced]
    .map((label) => label?.textContent?.slice(0, 256) ?? '')
    .join(' ')
}

export function visible(element: Element): boolean {
  return (
    element.isConnected &&
    element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !element.closest('[hidden], [inert], [aria-hidden="true"]')
  )
}

export function sensitive(element: Element): boolean {
  return protectedField(element, false)
}

export function protectedField(element: Element, shownByLabel: boolean): boolean {
  if (element instanceof HTMLInputElement && ['password', 'hidden'].includes(element.type))
    return true
  if (!element.matches(HTML_FIELDS)) return false
  if (
    (!shownByLabel && !visible(element)) ||
    isProtected(`${attributes(element)} ${labels(element)}`)
  )
    return true
  const group = element.closest(GROUPS)

  if (!group) return false
  const legend = group.querySelector('legend')?.textContent ?? ''

  return (
    group.matches('[data-otp], [data-input-otp]') ||
    isProtected(`${attributes(group)} ${labels(group)} ${legend.slice(0, 256)}`)
  )
}

export function editable(element: Element): element is HTMLElement {
  if (element instanceof HTMLInputElement)
    return (
      !element.disabled &&
      !element.readOnly &&
      ['text', 'search', 'email', 'tel', 'url'].includes(element.type)
    )
  if (element instanceof HTMLTextAreaElement) return !element.disabled && !element.readOnly

  return (
    element instanceof HTMLElement &&
    element.isContentEditable &&
    element.hasAttribute('contenteditable')
  )
}

export function unsafeTarget(element: Element): boolean {
  if (!visible(element) || sensitive(element)) return true
  const field = element.closest(HTML_FIELDS)

  if (field && sensitive(field)) return true
  if (element instanceof HTMLLabelElement && element.control && sensitive(element.control))
    return true

  const actionForm = element instanceof HTMLButtonElement ? element.form : undefined
  const root = actionForm ?? element

  return Array.from(root.querySelectorAll(HTML_FIELDS)).some(sensitive)
}

function longEnoughToMatch(value: string): boolean {
  let count = 0

  for (const _ of characters.segment(value)) {
    if (++count === 4) return true
  }

  return false
}

/** Mask repetitions of protected values in ordinary labels and text as well. */
export function redactor(root: Document): (value: string) => string {
  const secrets = new Set<string>()
  const fields = root.querySelectorAll(HTML_FIELDS)

  if (fields.length > 5000) throw new Error('Document too large to classify')
  for (const field of fields) {
    if (!sensitive(field)) continue
    const value =
      field instanceof HTMLInputElement ||
      field instanceof HTMLTextAreaElement ||
      field instanceof HTMLSelectElement
        ? field.value
        : field.textContent

    if (value && longEnoughToMatch(value)) secrets.add(value)
  }
  const sorted = [...secrets].sort((a, b) => b.length - a.length)

  return (value) =>
    sorted.some((secret) => value.includes(secret)) ? REDACTED : value.slice(0, 300)
}
