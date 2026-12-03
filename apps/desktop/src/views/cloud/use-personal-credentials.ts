// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useCallback, useEffect, useState } from 'react'

import { api } from '../../api'
import { useGoogleConnectionStatus } from '../../mexerica/use-google-connection-status'
import { PERSONAL_CREDENTIALS_CHANGED } from '../settings/personalCredentials'

import type { PersonalCredential } from '../../types'

/** The member's own accounts and whether this team can connect Google ones, kept fresh. */
export function usePersonalCredentials(teamId: string) {
  const [credentials, setCredentials] = useState<PersonalCredential[] | null>(null)
  // Whether Google accounts can connect here; unknown (null) leaves Connect to say why if not.
  const googleClient = useGoogleConnectionStatus(teamId) ?? null
  // Status only decorates the rows; if it cannot be read they still offer Connect.
  const refresh = useCallback(() => {
    void api
      .atlasListPersonalCredentials()
      .then(setCredentials)
      .catch(() => setCredentials(null))
  }, [])

  useEffect(() => {
    refresh()
    window.addEventListener('focus', refresh)
    window.addEventListener(PERSONAL_CREDENTIALS_CHANGED, refresh)

    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener(PERSONAL_CREDENTIALS_CHANGED, refresh)
    }
  }, [refresh])

  return { credentials, googleClient, refresh }
}
