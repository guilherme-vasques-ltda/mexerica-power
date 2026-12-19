// The two steps of a public action (MEP-1289): the first call stores what was shown and hands
// back a token; the action runs only with that token, on a later turn of the person, for the
// same post, time and unchanged text.
import { AppError } from '@/lib/errors'

import { findDraft } from './posts'
import { ottoConfirmations, randomToken, ready, sha256 } from './store'

import type { OttoDeps } from './client'
import type { Owner } from './connections'
import type { OttoPostView } from './posts'
import type { OttoConnection } from './store'

const CONFIRM_MS = 30 * 60 * 1000

export type Call = {
  owner: Owner
  botId: string
  turnKey: string
  accounts: OttoConnection[]
  pick: (accountId?: string) => OttoConnection
}

export function picker(accounts: OttoConnection[]) {
  return (accountId?: string) => {
    const only = accounts.length === 1 ? accounts[0] : undefined
    const row = accountId
      ? accounts.find((candidate) => candidate._id.toHexString() === accountId)
      : only

    if (!row) {
      throw new AppError(
        400,
        'otto_account_required',
        accountId ? 'This Bot may not use that Otto account' : 'Pass accountId from otto_accounts',
      )
    }

    return row
  }
}

const textHash = (post: OttoPostView) => sha256(JSON.stringify([post.network, post.items]))

/**
 * The two steps of a public action: the first call stores what was shown and hands back a token;
 * the action runs only with that token, on a later turn of the person, for the same post, time and
 * unchanged text.
 */
export async function confirmed(
  call: Call,
  row: OttoConnection,
  input: { action: 'publish' | 'schedule'; postId: string; at: string | null; token?: string },
  deps: { otto: OttoDeps; now: () => number },
): Promise<{ ok: true; post: OttoPostView } | { ok: false; reply: unknown }> {
  const post = await findDraft(row, input.postId, deps.otto)

  if (!post) {
    throw new AppError(409, 'otto_not_a_draft', 'Only a draft can be published or scheduled')
  }
  await ready()
  const connectionId = row._id.toHexString()
  const scope = {
    teamId: call.owner.teamId,
    userId: call.owner.userId,
    botId: call.botId,
    connectionId,
    action: input.action,
    postId: input.postId,
    at: input.at,
  }

  if (input.token) {
    const stored = await ottoConfirmations().findOneAndDelete({
      _id: sha256(input.token),
      ...scope,
      expiresAt: { $gt: new Date(deps.now()) },
    })

    if (stored && stored.turnKey !== call.turnKey && stored.textHash === textHash(post)) {
      return { ok: true, post }
    }
    if (stored?.turnKey === call.turnKey) {
      return {
        ok: false,
        reply: {
          needsConfirmation: true,
          problem:
            'The person has not answered yet. Show the text and wait for their yes in a new message; then start again without confirmation.',
        },
      }
    }
  }
  const token = randomToken()

  await ottoConfirmations().insertOne({
    _id: sha256(token),
    ...scope,
    textHash: textHash(post),
    turnKey: call.turnKey,
    expiresAt: new Date(deps.now() + CONFIRM_MS),
  })

  return {
    ok: false,
    reply: {
      needsConfirmation: true,
      confirmation: token,
      action: input.action,
      at: input.at,
      account: row.name,
      post,
      instruction:
        'Show the person this exact text, the network and the time, and ask for their ok. Only after they say yes in a new message, call again with this confirmation (valid 30 minutes). If they ask for changes, use otto_edit_post instead.',
    },
  }
}
