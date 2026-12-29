/**
 * What a list row never shows and nothing on the way to it reads (see `listRow` and
 * `serializeConversationDoc`), so a polled listing leaves it in the database: it was over half
 * of what a poll decoded. It names what stays out, so a new field is listed until added here.
 */
export const NOT_IN_A_ROW = {
  timelineEvents: 0,
  compactionSummary: 0,
  claudeCodePreviewContext: 0,
  composerCardReceipts: 0,
  initialSessionConfig: 0,
  modelFallback: 0,
  runtimeMigration: 0,
  archiveLog: 0,
  'claudeCodePreview.sessionConfig.options': 0,
  'closedInputRequests.question': 0,
  'closedInputRequests.resolution': 0,
  'closedInputRequests.stated': 0,
  'closedInputRequests.slackMessages': 0,
} as const
