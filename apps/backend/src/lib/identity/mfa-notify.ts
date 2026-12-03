// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { escapeHtml, isEmailConfigured, sendEmail } from '@/lib/email'
import { logEvent } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'

type MfaNotice =
  { kind: 'enabled' | 'disabled' | 'reset' } | { kind: 'recovery-code-used'; remaining: number }

export function buildMfaEmail(notice: MfaNotice) {
  const [subject, line] = (() => {
    switch (notice.kind) {
      case 'enabled':
        return [
          'Two-factor authentication turned on',
          `Two-factor authentication was turned on for your ${BRAND_NAME} account.`,
        ] as const
      case 'disabled':
        return [
          'Two-factor authentication turned off',
          `Two-factor authentication was turned off for your ${BRAND_NAME} account.`,
        ] as const
      case 'reset':
        return [
          'Two-factor authentication was reset',
          `${BRAND_NAME} support turned off two-factor authentication on your account at your request, and signed it out everywhere, CLI tokens included.`,
        ] as const
      case 'recovery-code-used':
        return [
          'A recovery code was used',
          `A recovery code was used to verify your ${BRAND_NAME} account. ${String(notice.remaining)} remain.`,
        ] as const
    }
  })()
  const notYou = `Not you? Open ${BRAND_NAME}, go to Settings → Account → Signed-in devices and sign out the devices you don't recognise, then reset your password from the sign-in screen.`

  return {
    subject,
    text: `${line}\n\n${notYou}`,
    html: `<p>${escapeHtml(line)}</p><p style="color:#55555e">${escapeHtml(notYou)}</p>`,
  }
}

/** Best effort, like the sign-in alert: a failed email never fails the change. */
export async function notify(to: string, notice: MfaNotice): Promise<void> {
  if (!isEmailConfigured()) return
  try {
    await sendEmail({ to, ...buildMfaEmail(notice) })
  } catch (err) {
    logEvent('warn', 'auth.mfa.notify_failed', {
      error: err instanceof Error ? err.message : String(err),
    })
  }
}
