// The fixed lock (MEP-1220): Skyberga acts without asking, except at a password field, the
// Vault and a payment, where the action waits on the approval card. No setting turns it off.
// The panel, Live and Quick all ask here. Protected apps and secure input stay refused before.
import {
  PAYMENT_BUNDLES,
  PAYMENT_DOMAINS,
  PAYMENT_FIELDS,
  PAYMENT_NAMES,
} from './payment-surfaces.ts'
import { matchesProtectedApp, normalize } from './surface-policy.ts'

import type { ActionIntent } from '../../../../../../packages/skyberga/src/v1.3.ts'

export type ConfirmReason = 'password' | 'vault' | 'payment'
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

/** The same lock for an action the session controller is about to run. */
export function intentConfirmReason({ target, browser }: ActionIntent): ConfirmReason | null {
  return confirmReason({
    role: target.semantic.role,
    label: target.semantic.redactedLabel,
    appName: target.appName,
    windowTitle: target.redactedWindowTitle,
    url: browser?.url,
  })
}
