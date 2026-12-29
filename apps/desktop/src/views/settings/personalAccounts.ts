// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { isGoogle, isTeamScoped, MICROSOFT_PROVIDERS } from '../../types/personal-credentials.ts'

import type { PersonalCredential, PersonalCredentialProvider } from '../../types'

/** Microsoft connections are distinct within each team. */
export const MULTI_ACCOUNT_PROVIDERS: readonly PersonalCredentialProvider[] = [
  'github',
  'linear',
  ...MICROSOFT_PROVIDERS,
]

/** Every account that applies in this team: Google grants are per team. */
export function credentialsFor(
  credentials: PersonalCredential[] | null,
  provider: PersonalCredentialProvider,
  teamId: string | undefined,
): PersonalCredential[] {
  if (isTeamScoped(provider) && !teamId) return []
  const accounts = (credentials ?? []).filter(
    (c) => c.provider === provider && (!isTeamScoped(provider) || c.teamId === teamId),
  )

  if (!(MICROSOFT_PROVIDERS as readonly string[]).includes(provider)) return accounts

  return accounts.map((account) =>
    account.login === 'Microsoft account'
      ? { ...account, login: `${account.login} · ${account.id.slice(-8)}` }
      : account,
  )
}

// Personal connectors that also appear in the team integration catalog.
export const PERSONAL_CATEGORY: Record<string, string> = {
  gmail: 'messaging',
  outlook: 'messaging',
  'microsoft-teams': 'messaging',
  'google-drive': 'document',
  onedrive: 'document',
  'google-calendar': 'project-management',
  'outlook-calendar': 'project-management',
}

/**
 * Which confirmation text a disconnect shows: GitHub and Linear name the account, Google
 * explains its shared grant, and every other provider gets the neutral sentence.
 */
export function disconnectCopy(
  provider: PersonalCredentialProvider,
): 'account' | 'google' | 'neutral' {
  if (provider === 'github' || provider === 'linear') return 'account'

  return isGoogle(provider) ? 'google' : 'neutral'
}
