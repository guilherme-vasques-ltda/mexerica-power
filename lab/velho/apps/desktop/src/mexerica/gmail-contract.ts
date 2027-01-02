import { isNotFound, parseAtlasError } from '../api/errors.ts'

import type { PersonalCredentialProvider } from '../types/personal-credentials.ts'

export type GmailAccount = { id: string; login: string; displayName: string }

export type GmailGrant = { ids: string[]; activeId: string | null; revision: number }

/**
 * managedBy "connection-policies": the server moved Gmail names and access to the generic
 * connection names and per Bot permissions, so the Gmail-only controls step aside.
 */
export type GmailAccounts = {
  version: 1
  accounts: GmailAccount[]
  grant?: GmailGrant
  managedBy?: string
}

export const gmailManagedElsewhere = (value: GmailAccounts | null | undefined) =>
  value?.managedBy !== undefined

export type GmailChange =
  | { kind: 'rename'; connectionId: string; name: string }
  | { kind: 'grant'; botId: string; grant: GmailGrant }

export function gmailAccountsUnavailable(error: unknown): boolean {
  const { code } = parseAtlasError(error)

  return (
    code === 'gmail_accounts_disabled' ||
    code === 'route_not_found' ||
    (code === 'not_found' && !isNotFound(error))
  )
}

export function keepGmailProvider(
  ids: PersonalCredentialProvider[] | undefined,
  previouslyAllowed: boolean,
): PersonalCredentialProvider[] {
  const visible = (ids ?? []).filter((id) => id !== 'gmail')

  return previouslyAllowed ? [...visible, 'gmail'] : visible
}

export function namedGmailAccounts(value: unknown): GmailAccounts | null {
  if (!value || typeof value !== 'object' || !('version' in value) || value.version !== 1) {
    return null
  }

  if (
    !('accounts' in value) ||
    !Array.isArray(value.accounts) ||
    !value.accounts.every(
      (account) =>
        account &&
        typeof account.id === 'string' &&
        typeof account.login === 'string' &&
        typeof account.displayName === 'string',
    )
  ) {
    throw new Error('Invalid Gmail accounts response')
  }
  if ('managedBy' in value && typeof value.managedBy !== 'string') {
    throw new Error('Invalid Gmail accounts response')
  }
  if ('grant' in value) {
    const grant = value.grant as Partial<GmailGrant> | undefined

    if (
      !grant ||
      !Array.isArray(grant.ids) ||
      !grant.ids.every((id) => typeof id === 'string') ||
      !(
        grant.activeId === null ||
        (typeof grant.activeId === 'string' && grant.ids.includes(grant.activeId))
      ) ||
      typeof grant.revision !== 'number' ||
      !Number.isSafeInteger(grant.revision) ||
      grant.revision < 0
    ) {
      throw new Error('Invalid Gmail access response')
    }
  }

  return value as GmailAccounts
}
