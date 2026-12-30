import { createHash } from 'node:crypto'

export const GESTAO_OTP_SCOPE = 'gestao'

export const otpKey = (email: string, scope?: string) => {
  if (!scope) return email
  const prefix =
    scope === GESTAO_OTP_SCOPE
      ? 'gestao'
      : scope.startsWith('routine-notice:')
        ? 'routine-notice'
        : 'social-link'

  return `${prefix}:${sha256(email)}`
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}
