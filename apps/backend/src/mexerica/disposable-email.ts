import { domainToASCII } from 'node:url'

import { AppError } from '@/lib/errors'

import disposable from './disposable-email-domains.json' with { type: 'json' }

// Temporary-mail services the maintained list (see disposable-email-domains.json) lacks.
const EXTRA_DISPOSABLE_DOMAINS = ['tempmail.com', 'tememail.com']

const DISPOSABLE_DOMAINS = new Set<string>([...disposable.domains, ...EXTRA_DISPOSABLE_DOMAINS])

/** True when the domain, or any parent domain of it, is a temporary-mail service. */
export function isMexericaDisposableEmailDomain(domain: string): boolean {
  const name = domain.trim().toLowerCase().replace(/\.$/, '')
  const labels = (domainToASCII(name) || name).split('.')

  for (let i = 0; i < labels.length - 1; i += 1) {
    if (DISPOSABLE_DOMAINS.has(labels.slice(i).join('.'))) return true
  }

  return false
}

export function isMexericaDisposableEmail(email: string): boolean {
  const at = email.lastIndexOf('@')

  return at >= 0 && isMexericaDisposableEmailDomain(email.slice(at + 1))
}

export const DISPOSABLE_EMAIL_CODE = 'disposable_email_not_allowed'

/**
 * Temporary addresses are refused on every way in: sign-up, sign-in, invitations and the
 * team's recognized domain. Personal providers (Gmail, Outlook...) are not refused here.
 * The desktop shows the text in the app's language, keyed on the code.
 */
export function assertEmailNotDisposable(email: string): void {
  if (isMexericaDisposableEmail(email))
    throw new AppError(
      400,
      DISPOSABLE_EMAIL_CODE,
      'Temporary email addresses are not accepted. Use another email address.',
    )
}
