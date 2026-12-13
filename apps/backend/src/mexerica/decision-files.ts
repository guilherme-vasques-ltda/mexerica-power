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
