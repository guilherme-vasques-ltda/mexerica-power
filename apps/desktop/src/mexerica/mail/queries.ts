// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { queryClient } from '../../lib/query/client'
import { catalogKey } from '../plugins/catalog-key'

import { mailClient } from './client'
import { mailErrorCode } from './errors'
import { mailKeys } from './keys'
import { forgetAccounts, isGmail, isRefusal, noteRefusal, refusable, refusalOf } from './refusals'

import type { MailScope } from './client'
import type {
  MailAccount,
  MailFolder,
  MailState,
  MessageSummary,
} from '../../../shared/mexerica/mail-contract'
import type { InfiniteData } from '@tanstack/react-query'

export { mailKeys } from './keys'
export { isGmail } from './refusals'

/** Refreshing keeps a large mailbox quiet: on focus, and every two minutes while in view. */
const LIST_REFRESH_MS = 120_000

/**
 * A connected Gmail pays one external request per message listed, so what was read from it stays in
 * memory and is only read again when the person asks: a refresh, an action or a place not yet open.
 */
const GMAIL_KEPT = {
  staleTime: Infinity,
  refetchInterval: false,
  // A failed read leaves a query stale, so these are off and not only left to staleTime.
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
} as const
/** How long a Gmail list still answers after it left the screen. */
const GMAIL_MEMORY_MS = 30 * 60_000

const listPolicy = (gmail: boolean) =>
  gmail ? { ...GMAIL_KEPT, gcTime: GMAIL_MEMORY_MS } : { refetchInterval: LIST_REFRESH_MS }

/** Only the team and person in use keep mail in memory. */
function forgetOtherScopes({ teamId, userId }: MailScope) {
  queryClient.removeQueries({
    predicate: ({ queryKey: [kind, team, area, user] }) =>
      kind === 'team' && area === 'mail' && (team !== teamId || user !== userId),
  })
}

export function useMailState(scope: MailScope, enabled = true) {
  const { teamId, userId } = scope

  // The app's rail asks this for the team on screen, so changing team is seen here.
  useEffect(() => {
    if (teamId && userId) forgetOtherScopes({ teamId, userId })
  }, [teamId, userId])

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

/**
 * The server answers this from its own records, at no cost in Gmail requests, so it is asked on
 * every opening and return: it is how a Gmail unlinked anywhere is noticed.
 */
export function useMailAccounts(scope: MailScope) {
  return useQuery(
    {
      queryKey: mailKeys.accounts(scope),
      queryFn: async () => {
        const accounts = await mailClient(scope).accounts()
        const open = new Set(accounts.filter((item) => !refusalOf(item, {})).map((item) => item.id))

        forgetAccounts(scope, (id) => !open.has(id))

        return accounts
      },
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
      refetchInterval: (query) => (query.state.data?.some(isGmail) ? LIST_REFRESH_MS : false),
    },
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

export function useMailFolders(scope: MailScope, account: MailAccount | undefined) {
  const accountId = account?.id ?? ''

  return useQuery(
    {
      queryKey: mailKeys.folders(scope, accountId),
      queryFn: () => refusable(scope, accountId, mailClient(scope).folders(accountId)),
      enabled: Boolean(accountId),
      ...listPolicy(isGmail(account)),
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
  gmail: boolean,
) {
  return useQuery(
    {
      queryKey: mailKeys.message(scope, open.accountId, open.id, images),
      queryFn: () =>
        refusable(
          scope,
          open.accountId,
          mailClient(scope).message(open.accountId, open.id, images || undefined),
        ),
      ...(gmail ? GMAIL_KEPT : { staleTime: 5 * 60_000 }),
    },
    queryClient,
  )
}

export type MailPlace =
  { accountId: string; folder: string; gmail: boolean } | { all: MailAccount[] }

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
  /** The first page on screen, when it is being read again. */
  previous?: ListPage,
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
                ...(isGmail(place.all.find((account) => account.id === accountId))
                  ? { staleTime: Infinity, gcTime: GMAIL_MEMORY_MS }
                  : {}),
              }),
            )
          : place.folder

      return {
        accountId,
        page: await client.messages(accountId, folder, q, cursors?.[accountId] ?? undefined),
      }
    }),
  )

  results.forEach((result, at) => {
    if (result.status === 'rejected') noteRefusal(scope, wanted[at], result.reason)
  })
  const read = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))
  const failure = results.find((result) => result.status === 'rejected')
  const cannot = (result: (typeof results)[number]) =>
    result.status === 'rejected' && mailErrorCode(result.reason) === 'mail_search_unsupported'

  // Loading older messages is all or nothing, so no account is silently skipped.
  if (failure && (cursors || !read.length)) throw failure.reason

  // A Gmail that failed for a moment keeps what it last answered; only a refusal takes it away.
  const kept = wanted.flatMap((accountId, at) => {
    const result = results[at]
    const last = previous?.inboxes.find((inbox) => inbox.accountId === accountId)
    const gmail = 'all' in place && isGmail(place.all.find((account) => account.id === accountId))

    if (result.status === 'fulfilled' || !gmail || !last || isRefusal(result.reason)) return []
    const nextCursor = previous?.cursors[accountId] ?? null

    return [{ accountId, page: { messages: last.messages, nextCursor } }]
  })
  const shown = [...read, ...kept]

  return {
    messages: shown.flatMap(({ page }) => page.messages),
    cursors: Object.fromEntries(shown.map(({ accountId, page }) => [accountId, page.nextCursor])),
    failed: wanted.filter((_, at) => results[at].status === 'rejected' && !cannot(results[at])),
    unsupported: wanted.filter((_, at) => cannot(results[at])),
    inboxes: shown.map(({ accountId, page }) => ({ accountId, messages: page.messages })),
  }
}

export function useMailList(scope: MailScope, place: MailPlace, q: string) {
  const name =
    'all' in place
      ? ['all', ...place.all.map((account) => account.id)]
      : [place.accountId, place.folder]

  const queryKey = mailKeys.messages(scope, name, q)

  return useInfiniteQuery(
    {
      queryKey,
      queryFn: ({ pageParam }) => {
        const known = queryClient.getQueryData<InfiniteData<ListPage>>(queryKey)

        return readPage(scope, place, q, pageParam, pageParam ? undefined : known?.pages[0])
      },
      initialPageParam: null as Cursors | null,
      getNextPageParam: (_last: ListPage, pages: ListPage[]) => {
        const latest: Cursors = Object.assign({}, ...pages.map((page) => page.cursors))

        return Object.values(latest).some(Boolean) ? latest : undefined
      },
      // The merged view is one list, so one Gmail account in it is enough to keep all of it.
      ...listPolicy('all' in place ? place.all.some(isGmail) : place.gmail),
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
