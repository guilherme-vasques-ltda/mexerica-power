// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { personalCredentialsChanged, usePersonalCredentialsQuery } from '../../lib/query/account'
import { useGoogleConnectionStatus } from '../../mexerica/use-google-connection-status'

/** The member's own accounts and whether this team can connect Google ones, kept fresh. */
export function usePersonalCredentials(teamId: string) {
  // Status only decorates the rows; if it cannot be read they still offer Connect.
  const credentials = usePersonalCredentialsQuery().data ?? null
  // Whether Google accounts can connect here; unknown (null) leaves Connect to say why if not.
  const googleClient = useGoogleConnectionStatus(teamId) ?? null

  return { credentials, googleClient, refresh: personalCredentialsChanged }
}
