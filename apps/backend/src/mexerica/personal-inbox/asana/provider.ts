import { config } from '@/config'

import { listStories, taskOf } from './api'
import { forgetAccount, listingOf, paced } from './memory'
import { authorizeUrl, exchange, refresh, revoke } from './oauth'
import { asanaReplies } from './reply'

import type { InboxAccess, InboxContext, InboxDeps, InboxProvider } from '../types'

const CONTEXT_COMMENTS = 20

/** The comments of one task, oldest first, read when the person opens it. */
async function context(access: InboxAccess, ref: string, deps: InboxDeps): Promise<InboxContext> {
  const { taskGid } = taskOf(ref)
  const stories = await paced(access, deps.now?.() ?? Date.now(), () =>
    listStories(taskGid, access.accessToken, deps, {
      commentsOnly: true,
      limit: CONTEXT_COMMENTS,
    }),
  )
  const comments = stories.rows.filter((story) => story.kind === 'comment_added')

  return {
    entries: comments
      .map((story) => ({
        id: story.gid,
        ...(story.by?.name && { person: story.by.name }),
        text: story.text,
        at: new Date(story.at).toISOString(),
      }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    partial: !stories.whole,
    // The app names the task and its project from the row itself.
    target: { place: '', shared: false },
  }
}

/** The person's own Asana. It writes comments, and only once the person allows it. */
export const asanaProvider: InboxProvider = {
  source: 'asana',
  available: () => {
    const { clientId, clientSecret } = config.mexericaPersonalInbox.asana

    return Boolean(clientId && clientSecret)
  },
  canReply: () => true,
  replies: asanaReplies,
  authorizeUrl,
  exchange,
  refresh,
  revoke,
  list: listingOf,
  context,
  forget: async (accountId) => {
    forgetAccount(accountId)
  },
}
