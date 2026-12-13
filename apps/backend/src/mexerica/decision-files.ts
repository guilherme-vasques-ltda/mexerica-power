import { config } from '@/config'

/**
 * Files attached to an agent's question (request_user_decision `files`) stay off until it is
 * proven that only people allowed to read both the question and the file can open them
 * (MEP-481). While off, a question is published without its files on every path: the card in
 * the transcript, the Inbox record and the clients, which then draw it as a plain card.
 */
export function decisionFilesEnabled(enabled = config.mexericaDecisionFiles.enabled): boolean {
  return enabled
}

export function decisionFiles<T>(
  files: T[] | undefined,
  enabled = decisionFilesEnabled(),
): T[] | undefined {
  return enabled ? files : undefined
}

/** The `files` field of request_user_decision, offered only while files are on: off, a call naming them is refused. */
export function decisionFilesSchema<F>(field: F, enabled = decisionFilesEnabled()): { files?: F } {
  return enabled ? { files: field } : {}
}

/** The tool description's sentence about `files`, only while the field exists. */
export function decisionFilesHint(text: string, enabled = decisionFilesEnabled()): string {
  return enabled ? text : ''
}

/** The files a decision keeps, as the tool's input gave them: none while files are off. */
export function withDecisionFiles(
  files: unknown,
  enabled = decisionFilesEnabled(),
): { files?: string[] } {
  const kept = decisionFiles(Array.isArray(files) ? (files as string[]) : undefined, enabled)

  return kept?.length ? { files: kept } : {}
}
