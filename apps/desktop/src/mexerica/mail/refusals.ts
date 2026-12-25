// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// An account the person may no longer read: a Gmail unlinked, one switched off, or a sign-in refused.
// What was read from it leaves the screen and the memory. A passing failure is none of these.
import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { queryClient } from '../../lib/query/client'

import { mailErrorCode } from './errors'
import { mailKeys } from './keys'

import type { MailScope } from './client'
import type { MailAccount } from '../../../shared/mexerica/mail-contract'

const REFUSALS = new Set([
  'mail_gmail_off',
  'mail_gmail_reconnect',
  'mail_sign_in_again',
  'mail_outlook_off',
])

/** Why a request was refused, by account. */
export type Refused = Readonly<Record<string, string>>

export const isGmail = (account: MailAccount | undefined) => account?.provider === 'gmail'

export const isRefusal = (error: unknown) => REFUSALS.has(mailErrorCode(error) ?? '')

/** Why nothing of this account may show: the server's records, or a request it refused. */
export function refusalOf(account: MailAccount, refused: Refused): string | undefined {
  if (!isGmail(account) && !account.direct) return undefined
  if (account.status === 'reconnect')
    return account.direct ? 'mail_sign_in_again' : 'mail_gmail_reconnect'

  return account.off ? 'mail_gmail_off' : refused[account.id]
}

/** The accounts a kept list, folder tree or message was read from. */
function readFrom(key: readonly unknown[], at: number): unknown[] {
  if (key[at] === 'message') return [key[at + 1]]
  if (key[at] !== 'list') return []
  if (key[at + 1] === 'folders') return [key[at + 2]]

  // One account's folder, or `all` followed by every account; the search comes last.
  return key[at + 2] === 'all' ? key.slice(at + 3, -1) : [key[at + 2]]
}

/** Drops what was read from the accounts `gone` answers for. */
export function forgetAccounts(
  scope: MailScope,
  gone: (accountId: string) => boolean,
  type: 'all' | 'inactive' = 'all',
) {
  const root = mailKeys.all(scope)

  queryClient.removeQueries({
    queryKey: root,
    type,
    predicate: ({ queryKey }) => readFrom(queryKey, root.length).some((id) => gone(String(id))),
  })
}

/** Keeps a refusal, if that is what the failure is. */
export function noteRefusal(scope: MailScope, accountId: string, error: unknown) {
  const code = mailErrorCode(error)

  if (!code || !REFUSALS.has(code)) return
  queryClient.setQueryData<Refused>(mailKeys.refused(scope), (known) => ({
    ...known,
    [accountId]: code,
  }))
  // What no screen is showing goes now; the rest goes once the screen has closed it.
  forgetAccounts(scope, (id) => id === accountId, 'inactive')
}

export const refusable = <T>(scope: MailScope, accountId: string, read: Promise<T>): Promise<T> =>
  read.catch((error: unknown) => {
    noteRefusal(scope, accountId, error)
    throw error
  })

export function useRefusals(scope: MailScope): Refused {
  const { data } = useQuery(
    {
      queryKey: mailKeys.refused(scope),
      queryFn: (): Refused => ({}),
      initialData: (): Refused => ({}),
      enabled: false,
    },
    queryClient,
  )

  useEffect(() => {
    forgetAccounts(scope, (id) => Object.hasOwn(data, id))
  }, [scope, data])

  return data
}

/** The person asks again: the refusal is dropped and the account is read once more. */
export function askAgain(scope: MailScope, accountId: string) {
  queryClient.setQueryData<Refused>(mailKeys.refused(scope), (known) =>
    Object.fromEntries(Object.entries(known ?? {}).filter(([id]) => id !== accountId)),
  )
  void queryClient.invalidateQueries({ queryKey: mailKeys.accounts(scope) })
}

/** Leaving the page: the next opening asks once, as the connection may be back. */
export const forgetRefusals = (scope: MailScope) =>
  queryClient.removeQueries({ queryKey: mailKeys.refused(scope) })
