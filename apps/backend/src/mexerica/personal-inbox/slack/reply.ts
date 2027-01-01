// Replying in a thread of a public channel with the person's own token. The channel and the thread
// are confirmed right before, and the text cannot become a mention or a link nobody saw.
import { InboxError } from '../types'

import { asAccount, SlackRefused } from './client'
import { forgetContexts, markShared } from './context'
import { channelOf } from './lookups'
import { threadOf } from './read'
import { plainText } from './text'

import type { InboxReplies, InboxReplyRefusal, InboxSendOutcome } from '../types'

export const SLACK_WRITE_SCOPE = 'chat:write'
/** Marks our own message, so it can be recognised whatever Slack did to the text. */
const EVENT_TYPE = 'mexerica_reply'
const PAGE = 15
/** Slack's clock is not this one. */
const MARGIN_MS = 60_000

export const escapeText = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

const failed = (reason: InboxReplyRefusal): InboxSendOutcome => ({ state: 'failed', reason })

/** Nothing was posted; a token Slack refuses goes back to be renewed. */
function notPosted(error: unknown): InboxSendOutcome {
  if (!(error instanceof InboxError) || error.kind === 'auth') throw error

  if (error.kind === 'failed') return failed('unreachable')

  return failed(error.kind === 'rate_limited' ? 'rate_limited' : 'access')
}

export const slackReplies: InboxReplies = {
  allowed: (scopes) => scopes.includes(SLACK_WRITE_SCOPE),

  async send(account, { ref, text, operationId, seenShared, stillCurrent }, deps) {
    const { channelId, threadTs } = threadOf(ref)

    try {
      const channel = await channelOf(account, channelId, deps, true)

      if (!channel.visible) return failed('access')
      // Read again on screen, with the warning, before it is written outside the company.
      if (channel.external && !seenShared) {
        markShared(account.accountId, ref)

        return failed('shared')
      }
      const thread = { channel: channelId, message_ts: threadTs }

      await asAccount(account, 'chat.getPermalink', thread, deps)
    } catch (error) {
      return notPosted(error)
    }
    if (!(await stillCurrent())) return failed('changed')
    const metadata = { event_type: EVENT_TYPE, event_payload: { operation: operationId } }

    let posted: unknown

    try {
      const answer = await asAccount(
        account,
        'chat.postMessage',
        {
          channel: channelId,
          thread_ts: threadTs,
          text: escapeText(text),
          metadata: JSON.stringify(metadata),
        },
        deps,
      )

      posted = answer.ts
    } catch (error) {
      if (error instanceof SlackRefused) {
        return failed(error.kind === 'access' ? 'access' : 'rejected')
      }
      if (error instanceof InboxError && error.kind === 'rate_limited') {
        return failed('rate_limited')
      }
      if (error instanceof InboxError && error.kind === 'auth') throw error

      return { state: 'unknown' }
    }
    forgetContexts(account.accountId)

    return { state: 'sent', ...(typeof posted === 'string' && { message: posted }) }
  },

  async find(account, { ref, since, from, matches }, deps) {
    const { channelId, threadTs } = threadOf(ref)
    const start = (since - MARGIN_MS) / 1000
    const reply = await asAccount(
      account,
      'conversations.replies',
      {
        channel: channelId,
        ts: threadTs,
        oldest: from ?? start.toFixed(6),
        inclusive: 'true',
        include_all_metadata: 'true',
        limit: String(PAGE),
      },
      deps,
    )

    type Posted = {
      ts?: string
      user?: string
      text?: string
      metadata?: { event_type?: string; event_payload?: { operation?: string } }
    }
    const messages = Array.isArray(reply.messages) ? (reply.messages as Posted[]) : []
    const found = messages.find(({ ts, user, text, metadata }) => {
      if (user !== account.externalUserId || Number(ts) < start) return false
      const mark =
        metadata?.event_type === EVENT_TYPE ? metadata.event_payload?.operation : undefined

      return matches(
        plainText(text ?? '', () => undefined),
        mark,
        ts,
      )
    })
    const more = reply.has_more === true

    if (found) forgetContexts(account.accountId)

    return {
      found: found !== undefined,
      ...(found?.ts && { message: found.ts }),
      complete: !more,
      ...(more && { from: messages.at(-1)?.ts }),
    }
  },
}
