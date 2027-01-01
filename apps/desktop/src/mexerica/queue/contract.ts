import { announcesComputerWait } from '../computer-wait/contract.ts'

/** What the server announces for the chat's message queue (MEP-162). An old server announces nothing. */
export type QueueCapabilities = {
  /** A message sent while the agent works waits for the turn to end; Send now steers. */
  queueFirst: boolean
  reorder: boolean
  /** A send can wait on the server up to 24 hours for an offline computer (MEP-796). */
  computerWait: boolean
  /** Takes a message once however often it arrives, and resumes its files (MEP-725). */
  offlineSend?: true
  /** The server is retiring Mexerica Engine: new AI connections go to Pi. */
  engineRemoval?: true
}

export const NO_QUEUE_CAPABILITIES: QueueCapabilities = {
  queueFirst: false,
  reorder: false,
  computerWait: false,
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

export function announcesOfflineSend(value: unknown): boolean {
  const offer = record(record(value)?.offlineSend)

  return offer?.version === 1 && offer.resumeUploads === true
}

/** Only `true` turns a part on: a missing key, an old server or a strange answer leaves it off. */
export function parseQueueCapabilities(value: unknown): QueueCapabilities {
  const body = record(value)

  return {
    queueFirst: body?.queueFirst === true,
    reorder: body?.queueReorder === true,
    computerWait: announcesComputerWait(body),
    ...(announcesOfflineSend(body) ? { offlineSend: true as const } : {}),
    ...(body?.mexericaEngineRemoval === 1 ? { engineRemoval: true as const } : {}),
  }
}
