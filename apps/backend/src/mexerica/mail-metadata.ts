import type { MailBudget } from './mail-budget'

const IDS = new Set([
  'id',
  'messageId',
  'message_id',
  'threadId',
  'thread_id',
  'conversationId',
  'conversation_id',
  'parentFolderId',
  'parent_folder_id',
  'folderId',
  'folder_id',
  'attachmentId',
  'attachment_id',
  'draftId',
  'draft_id',
  'partId',
  'part_id',
  'historyId',
  'history_id',
  'changeKey',
  'change_key',
  'contentId',
  'content_id',
  'hitId',
  'conversationIndex',
])
const TOKENS = new Set([
  'nextPageToken',
  'next_page_token',
  'pageToken',
  'page_token',
  'nextCursor',
  'next_cursor',
  'skipToken',
  'skip_token',
  'cursor',
  'deltaToken',
  'delta_token',
])
const COUNTERS = new Set([
  'count',
  'total',
  'totalCount',
  'total_count',
  '@odata.count',
  'resultSizeEstimate',
  'result_size_estimate',
  'size',
  'sizeEstimate',
  'size_estimate',
  'page',
  'rank',
  'pageSize',
  'page_size',
  'limit',
  'offset',
  'totalPages',
  'total_pages',
  'numberOfMessages',
  'number_of_messages',
])
const FLAGS = new Set([
  'ok',
  'success',
  'isRead',
  'is_read',
  'isDraft',
  'is_draft',
  'hasAttachments',
  'has_attachments',
  'isInline',
  'is_inline',
  'hasMore',
  'moreResultsAvailable',
  'has_more',
  'isReadReceiptRequested',
  'isDeliveryReceiptRequested',
])
const DATES = new Set([
  'date',
  'messageTimestamp',
  'message_timestamp',
  'internalDate',
  'internal_date',
  'receivedAt',
  'received_at',
  'receivedDateTime',
  'received_date_time',
  'sentAt',
  'sent_at',
  'sentDateTime',
  'sent_date_time',
  'createdDateTime',
  'lastModifiedDateTime',
  'last_modified_date_time',
  'lastModified',
  'last_modified',
])

export const opaqueId = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-z\d_+/.-]{1,512}={0,2}$/iu.test(value)
const mimeType = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[a-z\d][a-z\d!#$&^_.+-]{0,63}\/[a-z\d][a-z\d!#$&^_.+-]{0,95}$/iu.test(value)
const PAGE = /^[a-z\d_+./~%-]{1,1024}={0,2}$/iu
const RFC_DATE =
  /^(?:[A-Z][a-z]{2}, )?\d{1,2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}(?::\d{2})? (?:[+-]\d{4}|GMT|UTC)$/u
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/u
const ISO_TIME = /^T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/u

export function validMailDate(value: string): boolean {
  return (
    /^\d{10,16}$/u.test(value) ||
    (((ISO_DAY.test(value.slice(0, 10)) &&
      (value.length === 10 || ISO_TIME.test(value.slice(10)))) ||
      RFC_DATE.test(value)) &&
      Number.isFinite(Date.parse(value)))
  )
}

function graphPaging(value: string, toolkit: string): boolean {
  if (toolkit !== 'outlook' || value.length > 4096) return false
  const url = URL.parse(value)

  return (
    url?.origin === 'https://graph.microsoft.com' &&
    url.username === '' &&
    url.password === '' &&
    url.hash === '' &&
    /^\/(?:v1\.0|beta)\/me\/(?:messages|mailFolders\/[a-z\d=_.-]+\/messages)$/iu.test(
      url.pathname,
    ) &&
    url.search !== '' &&
    [...url.searchParams].every(
      ([key, item]) =>
        (/^\$(?:skip|top)$/u.test(key) && /^\d{1,9}$/u.test(item)) ||
        (key === '$skiptoken' && PAGE.test(item)),
    )
  )
}

const MESSAGE_ID_KEYS = new Set(['internetMessageId', 'internet_message_id'])
const MAIL_STATE_KEYS = new Set(['importance', 'flagStatus'])
const GRAPH_PAGE_KEYS = new Set(['@odata.nextLink', 'nextLink', 'next_link'])
const MIME_KEYS = new Set(['mimeType', 'mime_type', 'mimetype', 'contentType', 'content_type'])

function projectMailString(key: string, value: string, toolkit: string, budget: MailBudget) {
  if (MESSAGE_ID_KEYS.has(key))
    return value.length <= 512 && MESSAGE_IDS.test(value) ? value : undefined
  if (MAIL_STATE_KEYS.has(key))
    return /^(?:low|normal|high|notFlagged|complete|flagged)$/u.test(value) ? value : undefined
  if (GRAPH_PAGE_KEYS.has(key)) return graphPaging(value, toolkit) ? value : undefined
  if (MIME_KEYS.has(key)) return mimeType(value) ? value : undefined
  if (IDS.has(key)) return opaqueId(value) ? budget.text(value) : undefined
  if (TOKENS.has(key)) return PAGE.test(value) ? budget.text(value) : undefined
}

export function projectMailMetadata(
  key: string,
  value: unknown,
  toolkit: string,
  budget: MailBudget,
  depth: number,
): unknown {
  const date = DATES.has(key)

  if (typeof value === 'string') {
    if (date) return validMailDate(value) ? value : undefined

    return projectMailString(key, value, toolkit, budget)
  }
  if (typeof value === 'boolean') return FLAGS.has(key) ? value : undefined
  if (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    (COUNTERS.has(key) || date || key === 'ok')
  )
    return value
  if ((key !== 'labelIds' && key !== 'label_ids') || !Array.isArray(value)) return undefined

  return value.filter((id: unknown) => {
    budget.visit(depth + 1)

    if (!opaqueId(id)) return false
    budget.text(id)

    return true
  })
}

export const MESSAGE_IDS =
  /^(?:<[a-z\d_.+%=-]+@[a-z\d_.-]+>)(?:\s+<[a-z\d_.+%=-]+@[a-z\d_.-]+>)*$/iu
