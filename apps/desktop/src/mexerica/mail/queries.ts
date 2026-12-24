// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every key starts with the team and the person, so another account or team never sees this cache.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'
import { catalogKey } from '../plugins/catalog-key'

import { mailClient } from './client'
import { mailErrorCode } from './errors'

import type { MailScope } from './client'
import type {
  MailAccount,
  MailFolder,
  MailState,
  MessageSummary,
} from '../../../shared/mexerica/mail-contract'

export const mailKeys = {
  all: ({ teamId, userId }: MailScope) => [...queryKeys.team(teamId), 'mail', userId] as const,
  state: (scope: MailScope) => [...mailKeys.all(scope), 'state'] as const,
  accounts: (scope: MailScope) => [...mailKeys.all(scope), 'accounts'] as const,
  gmail: (scope: MailScope) => [...mailKeys.all(scope), 'gmail'] as const,
  lists: (scope: MailScope) => [...mailKeys.all(scope), 'list'] as const,
  folders: (scope: MailScope, accountId: string) =>
    [...mailKeys.lists(scope), 'folders', accountId] as const,
  messages: (scope: MailScope, place: readonly string[], q: string) =>
    [...mailKeys.lists(scope), 'messages', ...place, q] as const,
  message: (scope: MailScope, accountId: string, id: string, images: boolean) =>
    [...mailKeys.all(scope), 'message', accountId, id, images] as const,
  drafts: (scope: MailScope) => [...mailKeys.all(scope), 'drafts'] as const,
}

/** Refreshing keeps a large mailbox quiet: on focus, and every two minutes while in view. */
const LIST_REFRESH_MS = 120_000

export function useMailState(scope: MailScope, enabled = true) {
  return useQuery(
    {
      queryKey: mailKeys.state(scope),
      queryFn: () => mailClient(scope).state(),
      enabled: enabled && Boolean(scope.userId && scope.teamId),
      staleTime: 60_000,
    },
    queryClient,
  )
}

export function useMailAccounts(scope: MailScope) {
  return useQuery(
    { queryKey: mailKeys.accounts(scope), queryFn: () => mailClient(scope).accounts() },
    queryClient,
  )
}

/** Always asked again: the person may have just connected one in Connectors. */
export function useGmailChoices(scope: MailScope) {
  return useQuery(
    {
      queryKey: mailKeys.gmail(scope),
      queryFn: () => mailClient(scope).gmailChoices(),
      staleTime: 0,
    },
    queryClient,
  )
}

export function useMailFolders(scope: MailScope, accountId: string | undefined) {
  return useQuery(
    {
      queryKey: mailKeys.folders(scope, accountId ?? ''),
      queryFn: () => mailClient(scope).folders(accountId ?? ''),
      enabled: Boolean(accountId),
      refetchInterval: LIST_REFRESH_MS,
    },
    queryClient,
  )
}

export function useMailDrafts(scope: MailScope) {
  return useQuery(
    { queryKey: mailKeys.drafts(scope), queryFn: () => mailClient(scope).drafts() },
    queryClient,
  )
}

export function useMailMessage(
  scope: MailScope,
  open: { accountId: string; id: string },
  images: boolean,
) {
  return useQuery(
    {
      queryKey: mailKeys.message(scope, open.accountId, open.id, images),
      queryFn: () => mailClient(scope).message(open.accountId, open.id, images || undefined),
      staleTime: 5 * 60_000,
    },
    queryClient,
  )
}

export type MailPlace = { accountId: string; folder: string } | { all: MailAccount[] }

/** Cursors of the accounts that still have older messages. */
type Cursors = Record<string, string | null>
type ListPage = {
  messages: MessageSummary[]
  cursors: Cursors
  /** Accounts that could not be read in the merged view. */
  failed: string[]
  /** Accounts in it whose server cannot do this search. */
  unsupported: string[]
  inboxes: { accountId: string; messages: MessageSummary[] }[]
}

const inboxPath = (folders: MailFolder[]) =>
  folders.find((folder) => folder.role === 'inbox')?.path ?? 'INBOX'

async function readPage(
  scope: MailScope,
  place: MailPlace,
  q: string,
  cursors: Cursors | null,
): Promise<ListPage> {
  const client = mailClient(scope)
  const ids = 'all' in place ? place.all.map((account) => account.id) : [place.accountId]
  const wanted = cursors ? ids.filter((id) => cursors[id]) : ids
  const results = await Promise.allSettled(
    wanted.map(async (accountId) => {
      const folder =
        'all' in place
          ? inboxPath(
              await queryClient.query({
                queryKey: mailKeys.folders(scope, accountId),
                queryFn: () => client.folders(accountId),
              }),
            )
          : place.folder

      return {
        accountId,
        page: await client.messages(accountId, folder, q, cursors?.[accountId] ?? undefined),
      }
    }),
  )
  const read = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  const failure = results.find((result) => result.status === 'rejected')
  const cannot = (result: (typeof results)[number]) =>
    result.status === 'rejected' && mailErrorCode(result.reason) === 'mail_search_unsupported'

  // Loading older messages is all or nothing, so no account is silently skipped.
  if (failure && (cursors || !read.length)) throw failure.reason

  return {
    messages: read.flatMap(({ page }) => page.messages),
    cursors: Object.fromEntries(read.map(({ accountId, page }) => [accountId, page.nextCursor])),
    failed: wanted.filter((_, at) => results[at].status === 'rejected' && !cannot(results[at])),
    unsupported: wanted.filter((_, at) => cannot(results[at])),
    inboxes: read.map(({ accountId, page }) => ({ accountId, messages: page.messages })),
  }
}

export function useMailList(scope: MailScope, place: MailPlace, q: string) {
  const name =
    'all' in place
      ? ['all', ...place.all.map((account) => account.id)]
      : [place.accountId, place.folder]

  return useInfiniteQuery(
    {
      queryKey: mailKeys.messages(scope, name, q),
      queryFn: ({ pageParam }) => readPage(scope, place, q, pageParam),
      initialPageParam: null as Cursors | null,
      getNextPageParam: (_last: ListPage, pages: ListPage[]) => {
        const latest: Cursors = Object.assign({}, ...pages.map((page) => page.cursors))

        return Object.values(latest).some(Boolean) ? latest : undefined
      },
      refetchInterval: LIST_REFRESH_MS,
    },
    queryClient,
  )
}

/** Keeps the new state. The plugin catalog says whether E-mail is on, so it is read again. */
export function keepMailState(scope: MailScope, state: MailState) {
  queryClient.setQueryData(mailKeys.state(scope), state)
  void queryClient.invalidateQueries({
    queryKey: catalogKey(scope.teamId, scope.userId),
    refetchType: 'all',
  })
}
