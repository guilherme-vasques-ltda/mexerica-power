// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Single source of truth for Composio tool write classification (MEP-900).
import { AppError } from '@/lib/errors'

export type ComposioProvenanceAction = 'read_only' | 'stamp' | 'block_non_direct'

export const READ_ONLY_COMPOSIO_TOOLS = new Set([
  // Gmail reads & internal mailbox organization (no outbound message content).
  'GMAIL_FETCH_EMAILS',
  'GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID',
  'GMAIL_FETCH_MESSAGE_BY_THREAD_ID',
  'GMAIL_GET_ATTACHMENT',
  'GMAIL_GET_CONTACTS',
  'GMAIL_GET_DRAFT',
  'GMAIL_GET_MESSAGE',
  'GMAIL_GET_PROFILE',
  'GMAIL_GET_THREAD',
  'GMAIL_LIST_DRAFTS',
  'GMAIL_LIST_FILTERS',
  'GMAIL_LIST_HISTORY',
  'GMAIL_LIST_LABELS',
  'GMAIL_LIST_SEND_AS',
  'GMAIL_LIST_THREADS',
  'GMAIL_NO_SUCH_TOOL',
  'GMAIL_SEARCH_EMAILS',
  'GMAIL_SEARCH_PEOPLE',
  'GMAIL_SETTINGS_SEND_AS_GET',
  'GMAIL_ADD_LABEL_TO_EMAIL',
  'GMAIL_BATCH_MODIFY_MESSAGES',
  'GMAIL_CREATE_LABEL',
  'GMAIL_DELETE_DRAFT',
  'GMAIL_DELETE_LABEL',
  'GMAIL_MODIFY_THREAD_LABELS',
  'GMAIL_MOVE_TO_TRASH',
  'GMAIL_PATCH_LABEL',
  'GMAIL_UNTRASH_MESSAGE',
  // Google Calendar reads (deletes/moves/attendee removals can notify guests -> block_non_direct).
  'GOOGLECALENDAR_EVENTS_GET',
  'GOOGLECALENDAR_EVENTS_INSTANCES',
  'GOOGLECALENDAR_EVENTS_LIST',
  'GOOGLECALENDAR_FIND_EVENT',
  'GOOGLECALENDAR_GET_CURRENT_DATE_TIME',
  'GOOGLECALENDAR_GET_CURRENT_USER',
  'GOOGLECALENDAR_SYNC_EVENTS',
  // Google Drive reads.
  'GOOGLEDRIVE_DOWNLOAD_FILE',
  'GOOGLEDRIVE_EXPORT_FILE',
  'GOOGLEDRIVE_FIND_FILE',
  'GOOGLEDRIVE_FIND_FOLDER',
  'GOOGLEDRIVE_GET_ABOUT',
  'GOOGLEDRIVE_GET_CHANGES_START_PAGE_TOKEN',
  'GOOGLEDRIVE_GET_COMMENT',
  'GOOGLEDRIVE_GET_FILE',
  'GOOGLEDRIVE_GET_FILE_METADATA',
  'GOOGLEDRIVE_LIST_CHANGES',
  'GOOGLEDRIVE_LIST_COMMENTS',
  'GOOGLEDRIVE_LIST_FILES',
  'GOOGLEDRIVE_LIST_REVISIONS',
  'GOOGLEDRIVE_LIST_SHARED_DRIVES',
  // Outlook Mail reads & folder management (draft attachment mutations -> block_non_direct).
  'OUTLOOK_BATCH_MOVE_MESSAGES',
  'OUTLOOK_BATCH_UPDATE_MESSAGES',
  'OUTLOOK_CREATE_MAIL_FOLDER',
  'OUTLOOK_DELETE_MESSAGE',
  'OUTLOOK_DOWNLOAD_OUTLOOK_ATTACHMENT',
  'OUTLOOK_GET_MAILBOX_SETTINGS',
  'OUTLOOK_GET_MAIL_FOLDER',
  'OUTLOOK_GET_MESSAGE',
  'OUTLOOK_GET_PROFILE',
  'OUTLOOK_GET_USER_BY_EMAIL',
  'OUTLOOK_LIST_CONTACTS',
  'OUTLOOK_LIST_MAIL_FOLDERS',
  'OUTLOOK_LIST_MAIL_FOLDER_MESSAGES',
  'OUTLOOK_LIST_MESSAGES',
  'OUTLOOK_LIST_OUTLOOK_ATTACHMENTS',
  'OUTLOOK_MOVE_MESSAGE',
  'OUTLOOK_QUERY_EMAILS',
  'OUTLOOK_SEARCH_EMAILS',
  'OUTLOOK_SEARCH_MESSAGES',
  'OUTLOOK_SEARCH_PEOPLE',
  // Outlook Calendar reads (deletes can notify attendees -> block_non_direct).
  'OUTLOOK_GET_CALENDAR',
  'OUTLOOK_GET_CALENDAR_EVENT',
  'OUTLOOK_GET_CALENDAR_SCHEDULE',
  'OUTLOOK_GET_CALENDAR_VIEW',
  'OUTLOOK_GET_EVENT',
  'OUTLOOK_LIST_CALENDARS',
  'OUTLOOK_LIST_EVENT_INSTANCES',
  'OUTLOOK_LIST_EVENTS',
  'OUTLOOK_SEARCH_EVENTS',
  // OneDrive reads & structural operations.
  'ONE_DRIVE_COPY_ITEM',
  'ONE_DRIVE_DELETE_ITEM',
  'ONE_DRIVE_DOWNLOAD_FILE',
  'ONE_DRIVE_DOWNLOAD_FILE_BY_PATH',
  'ONE_DRIVE_DOWNLOAD_ITEM_AS_FORMAT',
  'ONE_DRIVE_GET_DRIVE',
  'ONE_DRIVE_GET_ITEM',
  'ONE_DRIVE_GET_ITEM_BY_PATH',
  'ONE_DRIVE_GET_RECENT_ITEMS',
  'ONE_DRIVE_GET_ROOT',
  'ONE_DRIVE_GET_SPECIAL_FOLDER',
  'ONE_DRIVE_LIST_DRIVES',
  'ONE_DRIVE_LIST_FOLDER_CHILDREN',
  'ONE_DRIVE_MOVE_ITEM',
  'ONE_DRIVE_ONEDRIVE_CREATE_FOLDER',
  'ONE_DRIVE_ONEDRIVE_FIND_FILE',
  'ONE_DRIVE_ONEDRIVE_FIND_FOLDER',
  'ONE_DRIVE_ONEDRIVE_LIST_ITEMS',
  'ONE_DRIVE_PREVIEW_DRIVE_ITEM',
  'ONE_DRIVE_READ_WORKBOOK_RANGE',
  'ONE_DRIVE_RESTORE_DRIVE_ITEM',
  // Microsoft Teams reads.
  'MICROSOFT_TEAMS_CHATS_GET_ALL_CHATS',
  'MICROSOFT_TEAMS_CHATS_GET_ALL_MESSAGES',
  'MICROSOFT_TEAMS_GET_CHANNEL',
  'MICROSOFT_TEAMS_GET_CHANNEL_MESSAGE',
  'MICROSOFT_TEAMS_GET_CHANNEL_MESSAGE_REPLY',
  'MICROSOFT_TEAMS_GET_CHAT',
  'MICROSOFT_TEAMS_GET_CHAT_MESSAGE',
  'MICROSOFT_TEAMS_GET_MY_PROFILE',
  'MICROSOFT_TEAMS_GET_ONLINE_MEETING',
  'MICROSOFT_TEAMS_GET_PRIMARY_CHANNEL',
  'MICROSOFT_TEAMS_GET_TEAM_BY_ID',
  'MICROSOFT_TEAMS_LIST_CHANNELS',
  'MICROSOFT_TEAMS_LIST_CHAT',
  'MICROSOFT_TEAMS_LIST_CHAT_MEMBERS',
  'MICROSOFT_TEAMS_LIST_MESSAGE_REPLIES',
  'MICROSOFT_TEAMS_LIST_PINNED_MESSAGES',
  'MICROSOFT_TEAMS_LIST_USER_CHAT_MESSAGES',
  'MICROSOFT_TEAMS_LIST_USER_JOINED_TEAMS',
  'MICROSOFT_TEAMS_SEARCH_MESSAGES',
  'MICROSOFT_TEAMS_TEAMS_LIST',
  'MICROSOFT_TEAMS_TEAMS_LIST_CHANNELS',
  'MICROSOFT_TEAMS_TEAMS_LIST_CHANNEL_MESSAGES',
  'MICROSOFT_TEAMS_TEAMS_LIST_CHAT_MESSAGES',
  'MICROSOFT_TEAMS_WHO_AM_I',
])

export const GMAIL_BODY_TOOLS = new Set([
  'GMAIL_SEND_EMAIL',
  'GMAIL_CREATE_EMAIL_DRAFT',
  'GMAIL_UPDATE_DRAFT',
])
export const OUTLOOK_BODY_TOOLS = new Set([
  'OUTLOOK_SEND_EMAIL',
  'OUTLOOK_CREATE_DRAFT',
  'OUTLOOK_UPDATE_EMAIL',
])
export const OUTLOOK_REPLY_TOOLS = new Set([
  'OUTLOOK_REPLY_EMAIL',
  'OUTLOOK_REPLY_ALL',
  'OUTLOOK_FORWARD_MESSAGE',
  'OUTLOOK_CREATE_DRAFT_REPLY',
  'OUTLOOK_CREATE_FORWARD_DRAFT',
  'OUTLOOK_CREATE_REPLY_ALL_DRAFT',
])
export const OUTLOOK_CONTACT_TOOLS = new Set(['OUTLOOK_CREATE_CONTACT', 'OUTLOOK_UPDATE_CONTACT'])
export const GCAL_CREATE_TOOLS = new Set([
  'GOOGLECALENDAR_CREATE_EVENT',
  'GOOGLECALENDAR_EVENTS_IMPORT',
])
export const GCAL_UPDATE_TOOLS = new Set([
  'GOOGLECALENDAR_UPDATE_EVENT',
  'GOOGLECALENDAR_PATCH_EVENT',
])
export const OUTLOOK_CAL_CREATE_TOOLS = new Set([
  'OUTLOOK_CREATE_CALENDAR_EVENT',
  'OUTLOOK_CALENDAR_CREATE_EVENT',
  'OUTLOOK_CREATE_CALENDAR_EVENT_IN_CALENDAR',
])
export const OUTLOOK_CAL_UPDATE_TOOLS = new Set([
  'OUTLOOK_UPDATE_CALENDAR_EVENT',
  'OUTLOOK_UPDATE_CALENDAR_EVENT_IN_CALENDAR',
])
export const OUTLOOK_CAL_EVENT_TOOLS = new Set([
  ...OUTLOOK_CAL_CREATE_TOOLS,
  ...OUTLOOK_CAL_UPDATE_TOOLS,
])
export const OUTLOOK_CAL_COMMENT_TOOLS = new Set([
  'OUTLOOK_CANCEL_EVENT',
  'OUTLOOK_CANCEL_CALENDAR_EVENT',
  'OUTLOOK_ACCEPT_EVENT',
  'OUTLOOK_DECLINE_EVENT',
])
export const DRIVE_COMMENT_TOOLS = new Set([
  'GOOGLEDRIVE_CREATE_COMMENT',
  'GOOGLEDRIVE_UPDATE_COMMENT',
  'GOOGLEDRIVE_CREATE_REPLY',
  'GOOGLEDRIVE_UPDATE_REPLY',
])
export const DRIVE_FILE_WRITE_TOOLS = new Set([
  'GOOGLEDRIVE_CREATE_FILE_FROM_TEXT',
  'GOOGLEDRIVE_CREATE_FILE',
  'GOOGLEDRIVE_UPLOAD_FILE',
  'GOOGLEDRIVE_UPDATE_FILE',
  'GOOGLEDRIVE_EDIT_FILE',
])
export const TEAMS_MESSAGE_TOOLS = new Set([
  'MICROSOFT_TEAMS_TEAMS_POST_CHANNEL_MESSAGE',
  'MICROSOFT_TEAMS_TEAMS_POST_CHAT_MESSAGE',
  'MICROSOFT_TEAMS_TEAMS_POST_MESSAGE_REPLY',
  'MICROSOFT_TEAMS_POST_MESSAGE_REPLY',
])
export const TEAMS_MEETING_TOOLS = new Set([
  'MICROSOFT_TEAMS_CREATE_MEETING',
  'MICROSOFT_TEAMS_CREATE_OR_GET_ONLINE_MEETING',
  'MICROSOFT_TEAMS_TEAMS_CREATE_CHAT',
])

const ALL_STAMPED_COMPOSIO_TOOLS = new Set([
  ...GMAIL_BODY_TOOLS,
  'GMAIL_REPLY_TO_THREAD',
  'GMAIL_FORWARD_MESSAGE',
  ...OUTLOOK_BODY_TOOLS,
  ...OUTLOOK_REPLY_TOOLS,
  ...OUTLOOK_CONTACT_TOOLS,
  ...GCAL_CREATE_TOOLS,
  ...GCAL_UPDATE_TOOLS,
  'GOOGLECALENDAR_QUICK_ADD',
  'GOOGLECALENDAR_BATCH_EVENTS',
  ...OUTLOOK_CAL_EVENT_TOOLS,
  ...OUTLOOK_CAL_COMMENT_TOOLS,
  ...DRIVE_COMMENT_TOOLS,
  ...DRIVE_FILE_WRITE_TOOLS,
  'ONE_DRIVE_ONEDRIVE_CREATE_TEXT_FILE',
  ...TEAMS_MESSAGE_TOOLS,
  ...TEAMS_MEETING_TOOLS,
])

export function classifyComposioToolProvenance(tool: string): ComposioProvenanceAction {
  if (READ_ONLY_COMPOSIO_TOOLS.has(tool)) return 'read_only'
  if (ALL_STAMPED_COMPOSIO_TOOLS.has(tool)) return 'stamp'

  return 'block_non_direct'
}

export function isProvenanceStampedComposioTool(tool: string): boolean {
  return ALL_STAMPED_COMPOSIO_TOOLS.has(tool)
}

/** Fail-closed schema verification before dispatching a stamped non-direct Composio write. */
export function assertComposioProvenanceSchema(
  tool: string,
  declared: ReadonlySet<string> | null,
  requiredFields: readonly string[] | undefined,
): void {
  if (!declared) {
    // Names no tool: a 5xx message with a name in capitals is replaced as if it were a server setting.
    throw new AppError(
      503,
      'provenance_schema_unavailable',
      'Could not check the arguments this action takes, so nothing was run',
    )
  }
  const missing = (requiredFields ?? []).filter((f) => !declared.has(f))

  if (missing.length > 0) {
    throw new AppError(
      403,
      'provenance_stamp_required',
      `${tool} does not declare stamped provenance field(s): ${missing.join(', ')}`,
    )
  }
}

const MAIL_BODY: Record<string, string> = {
  GMAIL_SEND_EMAIL: 'body',
  GMAIL_REPLY_TO_THREAD: 'message_body',
  OUTLOOK_SEND_EMAIL: 'body',
  OUTLOOK_REPLY_EMAIL: 'comment',
  OUTLOOK_REPLY_ALL: 'comment',
}

/** Shared final argument & empty-mail-body validator for `/composio/execute` and Catalog (MEP-900). */
export function validateComposioExecutionArguments(params: {
  tool: string
  args: Record<string, unknown>
  declared: ReadonlySet<string> | null
  requireSchema?: boolean
  requiredDeclaredFields?: readonly string[]
}): void {
  const { tool, args, declared, requireSchema, requiredDeclaredFields } = params

  if (requireSchema) assertComposioProvenanceSchema(tool, declared, requiredDeclaredFields)
  const unknown = declared ? Object.keys(args).filter((k) => !declared.has(k)) : []

  if (declared && unknown.length > 0) {
    throw new AppError(
      400,
      'unknown_tool_arguments',
      `${tool} does not take ${unknown.join(', ')}; it takes ${[...declared].join(', ')}`,
    )
  }
  const bodyField = MAIL_BODY[tool]
  const text = bodyField ? args[bodyField] : undefined

  if (bodyField && !args.attachment && (typeof text !== 'string' || !text.trim())) {
    throw new AppError(400, 'empty_mail_body', `${tool} needs a non-empty ${bodyField}`)
  }
}
