// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'
import { normalizeLanguage } from '@/mexerica/error-copy'
import mfaEmailCopy from '@/mexerica/mfa-email-copy.json'
import { fillTemplate, savedLanguage } from '@/mexerica/push-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

type MfaNotice =
  { kind: 'enabled' | 'disabled' | 'reset' } | { kind: 'recovery-code-used'; remaining: number }

type Key = 'enabled' | 'disabled' | 'reset' | 'recovery'
type Copy = Record<`${Key}Subject` | `${Key}Line` | 'notYou', string>

const COPY = mfaEmailCopy as Record<SupportedLanguage, Copy>

const KEYS: Record<MfaNotice['kind'], Key> = {
  enabled: 'enabled',
  disabled: 'disabled',
  reset: 'reset',
  'recovery-code-used': 'recovery',
}

/** In the account's saved language; English when it has none. */
export function buildMfaEmail(notice: MfaNotice, language: string | null = null) {
  const copy = COPY[normalizeLanguage(language) ?? 'en']
  const vars = {
    brand: BRAND_NAME,
    remaining: notice.kind === 'recovery-code-used' ? String(notice.remaining) : '',
  }
  const key = KEYS[notice.kind]
  const subject = fillTemplate(copy[`${key}Subject`], vars)
  const line = fillTemplate(copy[`${key}Line`], vars)
  const notYou = fillTemplate(copy.notYou, vars)

  return {
    subject,
    text: `${line}\n\n${notYou}`,
    html: `<p>${escapeHtml(line)}</p><p style="color:#55555e">${escapeHtml(notYou)}</p>`,
  }
}

/** Best effort, like the sign-in alert: a failed email never fails the change. */
export async function notify(to: string, notice: MfaNotice, userId: string): Promise<void> {
  if (!isEmailConfigured()) return
  try {
    const language = await savedLanguage(userId)

    await sendEmail({ to, ...buildMfaEmail(notice, language) })
  } catch (err) {
    logEvent('warn', 'auth.mfa.notify_failed', {
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
