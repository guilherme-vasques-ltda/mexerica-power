// The fixed lock (MEP-1220): Skyberga acts without asking, except at a password field, the
// Vault and a payment, where the action waits on the approval card. No setting turns it off.
// Main asks here with the raw local facts, before any redaction, and the trusted bundle id;
// only the class leaves. Protected apps and secure input stay refused before.
import {
  PAYMENT_BUNDLES,
  PAYMENT_DOMAINS,
  PAYMENT_FIELDS,
  PAYMENT_NAMES,
} from './payment-surfaces.ts'
import { matchesProtectedApp, normalize } from './surface-policy.ts'

import type { ApprovalLock } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type ConfirmReason = ApprovalLock
export type ConfirmFacts = {
  role?: string
  label?: string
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

export type AxFacts = { role: string; label?: string; title?: string; description?: string }
type AxPlace = { appName: string; windowTitle: string; bundleId?: string }

const axText = (value: unknown) =>
  typeof value === 'string' && value.length <= 1024 ? value : value === undefined ? '' : null

const FOCUS_KEYS = new Set(['focus', 'role', 'label', 'title', 'description'])

/**
 * The guard's focus answer: a focused control, or the window when AX says nothing is focused.
 * An AX error, a missing kind or any other shape is null, which the lock reads as locked.
 */
export function focusFacts(value: unknown): AxFacts | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { focus, role, label, title, description } = value as Record<string, unknown>
  const names = [axText(label), axText(title), axText(description)]

  if (
    (focus !== 'control' && focus !== 'none') ||
    !Object.keys(value).every((key) => FOCUS_KEYS.has(key)) ||
    typeof role !== 'string' ||
    !/^AX[A-Za-z]{1,48}$/.test(role) ||
    names.includes(null)
  )
    return null
  const [l, t, d] = names as string[]

  return { role, ...(l && { label: l }), ...(t && { title: t }), ...(d && { description: d }) }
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
  confirmReason({ ...place, role, label: [label, title, description].filter(Boolean).join(' ') })

/** Why this target needs the person's yes, or null when Skyberga may just act. */
export function confirmReason(facts: ConfirmFacts): ConfirmReason | null {
  const label = words(facts.label ?? '')
  const place = words(`${facts.appName ?? ''} ${facts.windowTitle ?? ''}`)
  const role = facts.role ?? ''

  if (
    role === 'AXSecureTextField' ||
    hasWord(label, PASSWORD_WORDS) ||
    PASSWORD_SCRIPTS.some((word) => (facts.label ?? '').includes(word))
  )
    return 'password'
  if (hasWord(label, VAULT_WORDS) || hasWord(place, VAULT_WORDS)) return 'vault'
  if (
    hasWord(label, PAYMENT_FIELDS) ||
    hasWord(place, PAYMENT_NAMES) ||
    matchesProtectedApp(PAYMENT_BUNDLES, { bundleId: facts.bundleId ?? '' }) ||
    paymentHost(facts.url)
  )
    return 'payment'

  return null
}
