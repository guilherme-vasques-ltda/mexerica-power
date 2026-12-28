// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'
import { normalizeLanguage } from '@/mexerica/error-copy'
import mfaEmailCopy from '@/mexerica/mfa-email-copy.json'
import { fillTemplate, savedLanguage } from '@/mexerica/push-copy'

import type { SupportedLanguage } from '@/mexerica/error-copy'

type MfaNotice =
  | { kind: 'enabled' | 'disabled' | 'reset' | 'passkey' }
  | { kind: 'recovery-code-used'; remaining: number }

type Key = 'enabled' | 'disabled' | 'reset' | 'passkey' | 'recovery'
type Copy = Record<`${Key}Subject` | `${Key}Line` | 'notYou', string>

const COPY = mfaEmailCopy as Record<SupportedLanguage, Copy>

const KEYS: Record<MfaNotice['kind'], Key> = {
  enabled: 'enabled',
  passkey: 'passkey',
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
    html: `<!DOCTYPE html>
<html lang="${normalizeLanguage(language) ?? 'en'}">
<head><meta charset="utf-8"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:32px 16px;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1a1a1e">
  <div style="max-width:440px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;border:1px solid #e6e6ea">
    <h1 style="margin:0 0 12px;font-size:18px;font-weight:600;line-height:1.35">${escapeHtml(subject)}</h1>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#33333a">${escapeHtml(line)}</p>
    <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e6e6ea;font-size:14px;line-height:1.6;color:#33333a">${escapeHtml(notYou)}</p>
  </div>
</body>
</html>`,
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
