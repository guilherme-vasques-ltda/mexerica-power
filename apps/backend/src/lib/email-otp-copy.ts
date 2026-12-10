import { escapeHtml } from '@/lib/email'
import { signInDevice, signInPlace } from '@/lib/request-origin'
import { BRAND_NAME } from '@/mexerica/brand'

import type { SignInSource } from '@/lib/request-origin'

export function requestedFrom(from: SignInSource): string {
  const place = signInPlace(from)
  const address = from.ip ? 'IP ' + from.ip : 'an unknown address'
  const approx = place ? ' (approximately ' + place + ')' : ''

  return `Requested from ${address}${approx} on ${signInDevice(from)}.`
}

export function otpEmailHtml(code: string, from: SignInSource): string {
  return `<!DOCTYPE html>
<html>
<body style="margin:0;padding:32px 16px;background:#f6f6f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#1a1a1e">
  <div style="max-width:420px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;border:1px solid #e6e6ea">
    <div style="font-size:16px;font-weight:600;margin-bottom:16px">Sign in to ${BRAND_NAME}</div>
    <div style="font-size:14px;color:#55555e;line-height:1.6;margin-bottom:24px">
      Use this code to finish signing in. It expires in 10 minutes.
    </div>
    <div style="font-size:32px;font-weight:700;letter-spacing:8px;text-align:center;padding:16px;background:#f6f6f8;border-radius:8px">${code}</div>
    <div style="font-size:12.5px;color:#55555e;line-height:1.6;margin-top:24px">
      ${escapeHtml(requestedFrom(from))}
    </div>
    <div style="font-size:12.5px;color:#8a8a94;line-height:1.6;margin-top:8px">
      If you didn't request this code, you can safely ignore this email.
    </div>
  </div>
</body>
</html>`
}
