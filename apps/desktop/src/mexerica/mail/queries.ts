// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Every key starts with the team and the person, so another account or team never sees this cache.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import { queryClient } from '../../lib/query/client'
import { queryKeys } from '../../lib/query/keys'

import { mailClient } from './client'
import { mailErrorCode } from './errors'

import type { MailScope } from './client'
import type {
  MailAccount,
  MailFolder,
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

export const isGmail = (account: MailAccount | undefined) => account?.provider === 'gmail'

const listPolicy = (gmail: boolean) =>
  gmail ? { ...GMAIL_KEPT, gcTime: GMAIL_MEMORY_MS } : { refetchInterval: LIST_REFRESH_MS }

/** A Gmail account whose connection was removed: nothing read from it may show again. */
export const isUnlinked = (account: MailAccount) =>
  isGmail(account) && account.status === 'reconnect'

/** The accounts a kept list, folder tree or message was read from. */
function readFrom(key: readonly unknown[], at: number): unknown[] {
  if (key[at] === 'message') return [key[at + 1]]
  if (key[at] !== 'list') return []
  if (key[at + 1] === 'folders') return [key[at + 2]]

  // One account's folder, or `all` followed by every account; the search comes last.
  return key[at + 2] === 'all' ? key.slice(at + 3, -1) : [key[at + 2]]
}

/** Drops what was read from an account that is gone or unlinked. */
function forgetUnlinked(scope: MailScope, accounts: MailAccount[]) {
  const live = new Set<unknown>(accounts.filter((item) => !isUnlinked(item)).map((item) => item.id))
  const root = mailKeys.all(scope)

  queryClient.removeQueries({
    queryKey: root,
    predicate: ({ queryKey }) => readFrom(queryKey, root.length).some((id) => !live.has(id)),
  })
}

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

        forgetUnlinked(scope, accounts)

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
      queryFn: () => mailClient(scope).folders(accountId),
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
      queryFn: () => mailClient(scope).message(open.accountId, open.id, images || undefined),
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
      // The merged view is one list, so one Gmail account in it is enough to keep all of it.
      ...listPolicy('all' in place ? place.all.some(isGmail) : place.gmail),
    },
    queryClient,
  )
}
