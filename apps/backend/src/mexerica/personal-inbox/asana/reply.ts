// Commenting on a task with the person's own token. The task is read right before, and the only
// write is a new comment in plain text: the task itself is never changed.
import { InboxError } from '../types'

import { assigneeOf, isGid, listStories, taskOf } from './api'
import { ask, bodyOf, retryAt } from './http'
import { keptOf, paced } from './memory'
import { ASANA_WRITE_SCOPE } from './oauth'

import type { InboxReplies, InboxReplyRefusal, InboxSendOutcome } from '../types'

const PAGES = 3
/** Asana's clock is not this one, and may be minutes away from it. */
const MARGIN_MS = 5 * 60_000

const failed = (reason: InboxReplyRefusal): InboxSendOutcome => ({ state: 'failed', reason })

/** Nothing was posted; a token Asana refuses goes back to be renewed. */
function notPosted(error: unknown): InboxSendOutcome {
  if (!(error instanceof InboxError) || error.kind === 'auth') throw error
  if (error.kind === 'failed') return failed('unreachable')

  return failed(error.kind === 'rate_limited' ? 'rate_limited' : 'access')
}

/** The id of the story just made; without it the comment is still known to be there. */
async function madeBy(response: Response) {
  const { data } = await bodyOf(response).catch(() => ({ data: undefined }))
  const gid = (data as { gid?: unknown } | undefined)?.gid

  return isGid(gid) ? { message: gid } : {}
}

/** What Asana's answer to the post says; an error on its side may have come after the comment. */
async function answered(response: Response): Promise<InboxSendOutcome> {
  const { status } = response

  if (status >= 200 && status < 300) return { state: 'sent', ...(await madeBy(response)) }
  if (status === 401) throw new InboxError('auth')
  if (status === 408 || status >= 500) return { state: 'unknown' }
  if (status === 429) return failed('rate_limited')

  return failed(status === 403 || status === 404 ? 'access' : 'rejected')
}

export const asanaReplies: InboxReplies = {
  allowed: (scopes) => scopes.includes(ASANA_WRITE_SCOPE),

  async send(account, { ref, text, stillCurrent }, deps) {
    const now = () => deps.now?.() ?? Date.now()
    const { taskGid } = taskOf(ref)

    try {
      const assignee = await paced(account, now(), () =>
        assigneeOf(taskGid, account.accessToken, deps),
      )

      if (assignee !== account.externalUserId) return failed('changed')
    } catch (error) {
      return notPosted(error)
    }
    if (!(await stillCurrent())) return failed('changed')
    const post: RequestInit = {
      method: 'POST',
      headers: {
        authorization: `Bearer ${account.accessToken}`,
        accept: 'application/json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ data: { text } }),
    }
    let response: Response

    try {
      response = await ask(`/api/1.0/tasks/${taskGid}/stories`, post, deps)
    } catch {
      return { state: 'unknown' }
    }
    if (response.status === 429) keptOf(account, now()).retryAt = retryAt(response, now())

    return answered(response)
  },

  async find(account, { ref, since, from, matches, taken }, deps) {
    const { taskGid } = taskOf(ref)
    const start = since - MARGIN_MS
    const stories = await paced(account, deps.now?.() ?? Date.now(), () =>
      listStories(taskGid, account.accessToken, deps, {
        commentsOnly: true,
        pages: PAGES,
        after: from ?? new Date(start).toISOString(),
      }),
    )
    const own = stories.rows.filter(
      (story) =>
        story.kind === 'comment_added' &&
        story.by?.gid === account.externalUserId &&
        Date.parse(story.at) >= start &&
        !taken(story.gid),
    )
    const found = own.find((story) => matches(story.text, undefined, story.gid))

    if (found) return { found: true, message: found.gid, complete: stories.whole }
    // Asana may give a text back changed, so any comment of theirs since then could be this one.
    // With no `from`, the next look starts where this one did and sees it again.
    if (own.length) return { found: false, complete: false }
    const last = stories.rows.at(-1)

    // Asana's filter gives the last one read again, so nothing of that second is skipped. A row
    // not understood may be theirs, so the next look has to read it again.
    return {
      found: false,
      complete: stories.whole,
      ...(!stories.whole && !stories.skipped && last && { from: last.at }),
    }
  },
}
