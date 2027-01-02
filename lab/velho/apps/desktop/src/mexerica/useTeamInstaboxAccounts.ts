import { useCallback, useEffect, useState } from 'react'

import { api } from '../api'

import type { InstaboxAccount } from '../api/device-types'

/** The team's own instabox accounts: null while read, [] when the read fails. */
export function useTeamInstaboxAccounts(teamId: string) {
  const [accounts, setAccounts] = useState<InstaboxAccount[] | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let cancelled = false

    void api.instaboxAccounts(teamId).then(
      (next) => !cancelled && setAccounts(next),
      () => !cancelled && setAccounts([]),
    )

    return () => {
      cancelled = true
    }
  }, [teamId, revision])

  return { accounts, reload: useCallback(() => setRevision((value) => value + 1), []) }
}
