import { AppError } from '@/lib/errors'

export type GmailGrant = { ids: string[]; activeId: string | null }

export const GMAIL_ACTIVE_HINT =
  'Use only this enabled Gmail account. Tell the user which account you are using. If the request names a different account or the sender is unclear, ask the owner to choose in Bot details before acting.'

export const GMAIL_GENERIC_HINT =
  'Use only the Gmail accounts enabled for you. Tell the user which account you are using. If the request names an account that is not enabled or the sender is unclear, ask the owner to enable it in Bot details before acting.'

export function legacyGmailId(
  legacy: { accountId: string | null; frozenAt: Date } | undefined,
  botCreatedAt?: Date,
): string | null {
  if (!legacy || (botCreatedAt && botCreatedAt >= legacy.frozenAt)) return null

  return legacy.accountId
}

export function normalizeGmailName(input: string): string {
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(input)) {
    throw new AppError(400, 'invalid_request', 'Connection names cannot contain control characters')
  }
  const name = input.normalize('NFC').trim().replace(/\s+/gu, ' ')

  if (!name || Array.from(name).length > 64) {
    throw new AppError(400, 'invalid_request', 'Connection names must contain 1–64 characters')
  }

  return name
}

export function gmailNameKey(name: string): string {
  return name.toLowerCase().normalize('NFC')
}

export function gmailAccountId(
  grant: GmailGrant | undefined,
  legacyAllowed: boolean,
  legacyId: string | null,
): string | null {
  if (!grant) return legacyAllowed ? legacyId : null

  return grant.activeId && grant.ids.includes(grant.activeId) ? grant.activeId : null
}

export function requireGmailAccount(
  grant: GmailGrant | undefined,
  legacyAllowed: boolean,
  legacyId: string | null,
  requested?: string,
): string {
  const id = gmailAccountId(grant, legacyAllowed, legacyId)

  if (!id) {
    throw new AppError(
      409,
      'personal_credential_account_required',
      'Ask the owner to choose the Gmail account in Bot details before using Gmail.',
    )
  }
  if (requested !== undefined && requested !== id) {
    throw new AppError(
      403,
      'personal_credential_not_selected',
      'This Gmail account is not selected',
    )
  }

  return id
}
