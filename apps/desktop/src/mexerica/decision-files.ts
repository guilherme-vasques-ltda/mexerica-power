import { DECISION_FILES_ENABLED } from './availability.ts'

/**
 * The transcript card reads request_user_decision as the agent called it, not the
 * record the server kept, so files the server refused are dropped here too while
 * they are off (MEP-481). The Inbox draws the record, which never has them then.
 */
export function transcriptChoice<T extends { files?: string[] }>(
  choice: T,
  enabled = DECISION_FILES_ENABLED,
): T {
  if (enabled || !choice.files) return choice
  const { files: _files, ...rest } = choice

  return rest as T
}
