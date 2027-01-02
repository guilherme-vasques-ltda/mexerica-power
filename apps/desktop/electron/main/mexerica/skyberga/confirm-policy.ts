// The fixed lock (MEP-1220): Skyberga acts without asking, except at a password field, the
// Vault and a payment, where the action waits on the approval card. No setting turns it off.
// Main asks here with the raw local facts, before any redaction, and the trusted bundle id;
// only the class leaves. Protected apps and secure input stay refused before.
import { books, finishesAs } from './booking-labels.ts'
import { paysNow } from './pay-labels.ts'
import {
  CARD_FIELDS,
  CARD_SCRIPTS,
  OTHER_CARDS,
  OTHER_SCRIPTS,
  PAYMENT_BUNDLES,
  PAYMENT_DOMAINS,
  PAYMENT_FIELDS,
  PAYMENT_NAMES,
} from './payment-surfaces.ts'
import { pressLocks, purchaseLabelKind } from './press-lock.ts'
import { matchesProtectedApp, normalize } from './surface-policy.ts'

import type { Pressed } from './press-lock.ts'
import type { ResolvedQuickApp } from './quick-runner-types.ts'
import type { ApprovalLock } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type ConfirmReason = ApprovalLock
export type ConfirmFacts = {
  role?: string
  /** Its name, or each of the names it goes by. */
  label?: string | readonly (string | undefined)[]
  appName?: string
  bundleId?: string
  windowTitle?: string | null
  url?: string | null
}

const PASSWORD_WORDS = [
  'password',
  'passcode',
  'passwort',
  'senha',
  'contrasena',
  'mot de passe',
  'kata sandi',
]
const PASSWORD_SCRIPTS = ['密码', '密碼', 'パスワード', '비밀번호', 'รหัสผ่าน']
const VAULT_WORDS = [
  'vault',
  'cofre',
  'boveda',
  'coffre',
  'one time code',
  'verification code',
  'codigo de verificacao',
  'codigo de verificacion',
  '2fa',
  'totp',
]

const words = (value: string) => ` ${normalize(value).replace(/[^\p{L}\p{N}]+/gu, ' ')} `
const hasWord = (text: string, list: readonly string[]) =>
  list.some((entry) => text.includes(words(entry)))

function paymentHost(url: string | null | undefined): boolean {
  try {
    const host = url ? new URL(url).hostname.toLowerCase() : ''

    return PAYMENT_DOMAINS.some((domain) => host === domain || host.endsWith('.' + domain))
  } catch {
    return false
  }
}

function finishesPurchase(role: string, label: string): boolean {
  const kind = purchaseLabelKind(role)

  return kind !== null && paysNow(label, kind === 'link')
}

export type AxFacts = {
  role: string
  label?: string
  title?: string
  description?: string
  /** The field where Finder edits a name. */
  nameField?: true
  /** The title of an event, in the editor of Calendar. */
  eventTitle?: true
  /** Where the cursor is in a text, how much is selected and how long the text is. */
  cursor?: string
  /** The main button of its sheet or dialog: a Return presses it, wherever the cursor is. */
  main?: string
  /**
   * With a menu of the app open, the item marked in it, by the names on the way to it. The menu takes
   * the keys, whichever control has the cursor. Empty when nothing is marked or it could not be read.
   */
  menu?: string
}
type AxPlace = { appName: string; windowTitle: string; bundleId?: string }

const axText = (value: unknown) =>
  typeof value === 'string' && value.length <= 1024 ? value : value === undefined ? '' : null

const FOCUS_KEYS = new Set([
  'focus',
  'role',
  'label',
  'title',
  'description',
  'nameField',
  'eventTitle',
  'cursor',
  'main',
  'menu',
])

/**
 * The guard's focus answer: a focused control, or the window when AX says nothing is focused.
 * An AX error, a missing kind or any other shape is null, which the lock reads as locked.
 */
export function focusFacts(value: unknown): AxFacts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { focus, role, label, title, description, nameField, eventTitle, cursor, main, menu } =
    value as Record<string, unknown>
  const names = [axText(label), axText(title), axText(description)]

  if (
    (focus !== 'control' && focus !== 'none') ||
    !Object.keys(value).every((key) => FOCUS_KEYS.has(key)) ||
    typeof role !== 'string' ||
    !/^AX[A-Za-z]{1,48}$/.test(role) ||
    names.includes(null) ||
    axText(main) === null ||
    axText(menu) === null ||
    [nameField, eventTitle].some(
      (mark) => mark !== undefined && (mark !== true || role !== 'AXTextField'),
    ) ||
    (cursor !== undefined && !(typeof cursor === 'string' && /^\d+:\d+:\d+$/.test(cursor)))
  )
    return null
  const [l, t, d] = names as string[]

  return {
    role,
    ...(l && { label: l }),
    ...(t && { title: t }),
    ...(d && { description: d }),
    ...(nameField === true && { nameField }),
    ...(eventTitle === true && { eventTitle }),
    ...(typeof cursor === 'string' && { cursor }),
    ...(typeof main === 'string' && main && { main }),
    ...(typeof menu === 'string' && { menu }),
  }
}

/** The guard's `--focus` output as text; anything that is not its JSON is null. */
export function readFocus(output: string): AxFacts | null {
  try {
    return focusFacts(JSON.parse(output))
  } catch {
    return null
  }
}

/** The lock for one raw AX node, read in main before any redaction. */
export const axLock = ({ role, label, title, description }: AxFacts, place: AxPlace) =>
  confirmReason({ ...place, role, label: [label, title, description] })

/** `clickLock` is for a click only: it lands on another button, drawn at the center of this one. */
type AxLocks = { lock: ConfirmReason | null; clickLock: ConfirmReason | null }

const CARD_FIELD = /^AX(?:TextField|ComboBox)$/u
/** The example that stands in an empty field: "1234 1234 1234 1234". */
const CARD_SAMPLE = /^(?:[\d•*xX]{4}[ -]?){3}[\d•*xX]{4}$/u

function namesCard(name: string) {
  const named = (list: readonly string[], scripts: readonly string[]) =>
    hasWord(words(name), list) || scripts.some((word) => name.includes(word))

  return named(CARD_FIELDS, CARD_SCRIPTS) && !named(OTHER_CARDS, OTHER_SCRIPTS)
}

/** Whether the window has a field for a card: a button that books, orders or finishes there pays. */
export function asksCard(nodes: readonly AxFacts[]) {
  /** The last text before a field: what the page shows as the name of one that has none. */
  let before = ''

  return nodes.some(({ role, label, title, description }) => {
    const name = [label, title, description].filter(Boolean).join(' ')

    if (role === 'AXStaticText' && name.trim()) before = name
    if (!CARD_FIELD.test(role)) return false
    const shown = name.trim() || before

    before = ''

    return CARD_SAMPLE.test(shown) || namesCard(shown)
  })
}

/** The locks of one window: a control's own, or the one of the button a press on it reaches. */
export function axLocks(nodes: readonly (AxFacts & Pressed)[], place: AxPlace) {
  const locks = pressLocks(nodes, (node) => axLock(node, place))
  const card = asksCard(nodes)
  const payment = ({ role, label, title, description }: AxFacts) => {
    const pays = (name?: string) => !!name && (books(name) || finishesAs(role, name))

    return card && [label, title, description].some(pays) ? 'payment' : null
  }
  const charges = pressLocks(nodes, payment)

  return (node: AxFacts & Pressed, parents: readonly (AxFacts & Pressed)[]): AxLocks => ({
    lock: axLock(node, place) ?? locks.around(parents),
    clickLock:
      locks.under(node) ??
      charges.around([node, ...parents]) ??
      charges.under(node) ??
      // Only drawn as a button, and inside none.
      (charges.reached([node, ...parents]) ? null : payment(node)),
  })
}

/** Why this target needs the person's yes, or null when Skyberga may just act. */
export function confirmReason(facts: ConfirmFacts): ConfirmReason | null {
  const names = [facts.label ?? ''].flat().filter((name) => typeof name === 'string')
  const name = names.join(' ')
  const label = words(name)
  const place = words(`${facts.appName ?? ''} ${facts.windowTitle ?? ''}`)
  const role = facts.role ?? ''

  if (
    role === 'AXSecureTextField' ||
    hasWord(label, PASSWORD_WORDS) ||
    PASSWORD_SCRIPTS.some((word) => name.includes(word))
  )
    return 'password'
  if (hasWord(label, VAULT_WORDS) || hasWord(place, VAULT_WORDS)) return 'vault'
  if (
    hasWord(label, PAYMENT_FIELDS) ||
    names.some((one) => finishesPurchase(role, one)) ||
    hasWord(place, PAYMENT_NAMES) ||
    matchesProtectedApp(PAYMENT_BUNDLES, { bundleId: facts.bundleId ?? '' }) ||
    paymentHost(facts.url)
  )
    return 'payment'

  return null
}

export function appOpenLocked({ name, shown, declared, bundleName, bundleId }: ResolvedQuickApp) {
  return [name, shown, declared, bundleName].some(
    (appName) => appName && confirmReason({ appName, bundleId }),
  )
}
