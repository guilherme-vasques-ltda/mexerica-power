// What the person asks of one source: to follow a thread, and to put a seen notice away.
import { ownedAccount } from './accounts'
import { inboxUnavailable, requireProvider } from './availability'
import { sourceFailure } from './list'
import { keyOf, refOf, setMark } from './marks'
import { withAccess } from './tokens'
import { InboxError } from './types'

import type { Owner } from './store'
import type { InboxDeps } from './types'
import { AppError } from '@/lib/errors'

export async function setFollow(
  owner: Owner,
  input: { accountId: string; key: string; following: boolean },
  deps: InboxDeps = {},
): Promise<void> {
  const { accountId, key, following } = input
  const row = await ownedAccount(owner, accountId)
  const provider = requireProvider(row.source, row.teamId)

  if (!provider.follow) throw inboxUnavailable()
  await provider
    .follow(accountId, refOf(accountId, key), following, deps)
    .catch((error: unknown) => {
      if (error instanceof InboxError && error.kind === 'access') {
        throw new AppError(404, 'personal_inbox_not_found', 'Not found in your Inbox')
      }
      throw error
    })
}

const LINK_REFUSALS = {
  invalid: [400, 'personal_inbox_link_invalid', 'That is not a link to a message'],
  workspace: [404, 'personal_inbox_link_workspace', 'That link is from another workspace'],
  private: [404, 'personal_inbox_link_private', 'This account sees no public channel there'],
  missing: [404, 'personal_inbox_link_missing', 'That message was not found'],
} as const

/** Follows the thread of a pasted link, with the account the person chose. */
export async function followLink(
  owner: Owner,
  input: { accountId: string; link: string },
  deps: InboxDeps = {},
): Promise<void> {
  const { accountId, link } = input
  const row = await ownedAccount(owner, accountId)
  const provider = requireProvider(row.source, row.teamId)

  if (!provider.followLink) throw inboxUnavailable()
  const { value } = await withAccess(row._id, deps, (access) =>
    provider.followLink!(access, link, deps),
  ).catch((error: unknown) => {
    throw sourceFailure(error)
  })

  if ('refused' in value) {
    const [status, code, message] = LINK_REFUSALS[value.refused]

    throw new AppError(status, code, message)
  }
  const { ref, version, created } = value
  // Asked for by hand: a new row is not news, and one set aside comes back.
  const action = created ? 'read' : 'restore'

  await setMark(owner, { accountId, key: keyOf(accountId, ref), version, action }, deps.now?.())
}

export async function acknowledgeGap(owner: Owner, accountId: string, until: string) {
  const row = await ownedAccount(owner, accountId)
  const provider = requireProvider(row.source, row.teamId)

  if (!provider.acknowledgeGap) throw inboxUnavailable()
  await provider.acknowledgeGap(accountId, new Date(until))
}
