import type { GmailRow } from './accounts'
import type { WatchContext } from './follow-up-guard'
import type { FollowUp } from './follow-up-policy'
import type { GmailMessage } from './gmail-message'

const threadFields =
  'id,threadId,internalDate,labelIds,payload(headers,mimeType,body/data,parts(mimeType,filename,headers,body/data))'

export async function readFollowUpThread(
  ctx: WatchContext,
  row: GmailRow,
  item: FollowUp,
  timeoutMs?: number,
): Promise<GmailMessage[] | undefined> {
  try {
    const thread = await ctx.connection.ask(
      row,
      ctx.run,
      {
        method: 'GET',
        path: `/threads/${item.threadId}`,
        query: { format: 'full', fields: `id,messages(${threadFields})` },
      },
      timeoutMs,
    )

    if (thread.id === item.threadId && Array.isArray(thread.messages)) return thread.messages
  } catch {
    // Provider errors may contain mailbox identifiers.
  }
}
