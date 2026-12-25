// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { describeMailError } from './errors'
import { askAgain } from './refusals'

import type { MailScope } from './client'
import type { MailAccount } from '../../../shared/mexerica/mail-contract'

/** Why an account shows nothing, and how to ask again. `named` says which, in a list of several. */
export function RefusedAccount({
  scope,
  account,
  code,
  named,
}: {
  scope: MailScope
  account: MailAccount
  code: string
  named?: boolean
}) {
  return (
    <div
      className={
        named ? 'flex items-center gap-2 px-4 py-1' : 'flex flex-col items-start gap-2 p-4'
      }
      role="status"
    >
      <p className={named ? 'min-w-0 flex-1 text-[12px] text-status-warning' : 'text-secondary'}>
        {named && <span dir="auto">{account.address}: </span>}
        {describeMailError(code)}
      </p>
      <Button
        size={named ? 'xs' : 'sm'}
        variant={named ? 'ghost' : 'secondary'}
        onClick={() => askAgain(scope, account.id)}
      >
        {t('Try again')}
      </Button>
    </div>
  )
}
