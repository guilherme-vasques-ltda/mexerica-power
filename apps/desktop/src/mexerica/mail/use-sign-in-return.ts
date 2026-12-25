// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect } from 'react'

import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'

import { describeMailError } from './errors'
import { mailKeys } from './queries'
import { askAgain } from './refusals'

import type { MailAccount } from '../../../shared/mexerica/mail-contract'
import type { MailScope } from './client'

/** The browser came back: the main process already finished the sign-in. */
export function useSignInReturn(scope: MailScope, onConnected: () => void) {
  useEffect(
    () =>
      window.api.onMailSignIn((result) => {
        const { userId = scope.userId, teamId = scope.teamId } = result
        const known =
          'account' in result &&
          queryClient
            .getQueryData<MailAccount[]>(mailKeys.accounts({ userId, teamId }))
            ?.some(({ id }) => id === result.account.id)

        if ('account' in result) askAgain({ userId, teamId }, result.account.id)
        void queryClient.invalidateQueries({ queryKey: mailKeys.all({ userId, teamId }) })
        if (userId !== scope.userId || teamId !== scope.teamId) return
        if ('error' in result) {
          toast.error(t("Couldn't connect the account"), describeMailError(result.error))

          return
        }
        toast.success(
          known ? t('Account updated') : t('{email} connected', { email: result.account.address }),
        )
        onConnected()
      }),
    [scope, onConnected],
  )
}
