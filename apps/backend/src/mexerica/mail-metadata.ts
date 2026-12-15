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

export function projectMailMetadata(
  key: string,
  value: unknown,
  toolkit: string,
  budget: MailBudget,
  depth: number,
): unknown {
  if (key === 'internetMessageId' || key === 'internet_message_id') {
    return typeof value === 'string' && value.length <= 512 && MESSAGE_IDS.test(value)
      ? value
      : undefined
  }
  if (key === 'importance' || key === 'flagStatus') {
    return typeof value === 'string' &&
      /^(?:low|normal|high|notFlagged|complete|flagged)$/u.test(value)
      ? value
      : undefined
  }
  if (IDS.has(key)) return opaqueId(value) ? budget.text(value) : undefined
  if (TOKENS.has(key))
    return typeof value === 'string' && PAGE.test(value) ? budget.text(value) : undefined
  if (FLAGS.has(key) && typeof value === 'boolean') return value
  if (
    (COUNTERS.has(key) || DATES.has(key) || key === 'ok') &&
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  )
    return value
  if (DATES.has(key) && typeof value === 'string' && validMailDate(value)) return value
  if (
    (key === '@odata.nextLink' || key === 'nextLink' || key === 'next_link') &&
    typeof value === 'string' &&
    graphPaging(value, toolkit)
  )
    return value
  if ((key === 'labelIds' || key === 'label_ids') && Array.isArray(value)) {
    return value.filter((id: unknown) => {
      budget.visit(depth + 1)

      if (!opaqueId(id)) return false
      budget.text(id)

      return true
    })
  }
  if (
    key === 'mimeType' ||
    key === 'mime_type' ||
    key === 'mimetype' ||
    key === 'contentType' ||
    key === 'content_type'
  ) {
    return mimeType(value) ? value : undefined
  }
}

export const MESSAGE_IDS =
  /^(?:<[a-z\d_.+%=-]+@[a-z\d_.-]+>)(?:\s+<[a-z\d_.+%=-]+@[a-z\d_.-]+>)*$/iu
