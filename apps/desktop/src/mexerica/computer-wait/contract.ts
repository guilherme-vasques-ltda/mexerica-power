// MEP-796: a send held on the server for an offline computer, up to 24 hours. Shared by
// Electron and the renderer, so both read the server's answers the same way.

import type { AgentMessageMention } from '../../api/agent-types'

/** A held send in the server queue: its record, its deadline, and the computer it waits for. */
export type ComputerWaitRef = {
  waitId: string
  expiresAt: string
  serverExpiresAt?: string
  sending?: boolean
  runtimeLabel?: string
}

/** A held send that did not run, which its sender can take back as a draft. */
export type ComputerWaitRecovery = {
  waitId: string
  messageId: string
  deliveryUncertain?: boolean
  /** `dispatching`: its delivery is being checked with the computer; nothing to do yet. */
  status: 'expired' | 'failed' | 'cancelled' | 'dispatching'
  text: string
  runtimeLabel?: string
  expiresAt: string
  endedAt?: string
}

/** The draft of a held send that did not run: it is never sent on its own. */
export type ComputerWaitDraft = {
  sourceWaitId: string
  status: ComputerWaitRecovery['status']
  text: string
  /** Files it carried, kept on the server for the draft. */
  attachments?: { groupId: string; files: { fileName: string; size: number | null }[] }[]
  /** Local copies of those files, for the composer; `missingFiles` could not be fetched. */
  filePaths?: string[]
  mentions?: AgentMessageMention[]
  missingFiles?: number
  automaticSend: false
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/**
 * Only a server that announces version 3 holds sends: it keeps them in order across replicas,
 * checks a lost delivery with the computer, and takes first messages, files, promotion and the
 * offer mid-send. Anything older keeps the short grace.
 */
export function announcesComputerWait(capabilities: unknown) {
  const wait = record(record(capabilities)?.computerWait)

  return (
    wait?.version === 3 &&
    wait.maxWaitSeconds === 86_400 &&
    wait.cancel === true &&
    wait.prepareDraft === true &&
    wait.firstMessage === true &&
    wait.attachments === true &&
    wait.promote === true &&
    wait.offer === true
  )
}

/** The server's offer, mid-send, to hold a message for its offline computer instead (409). */
export type ComputerWaitOffer = {
  reason: string
  runtimeId?: string
  computerName?: string
  maxWaitSeconds: number
}

/** Reads that offer out of a refused send's error body; anything else is not one. */
export function computerWaitOffer(body: unknown): ComputerWaitOffer | null {
  const error = record(record(body)?.error) ?? record(body)

  if (error?.code !== 'computer_wait_available') return null
  const details = record(error.details)

  if (!details || details.accepted !== false || details.maxWaitSeconds !== 86_400) return null

  return {
    reason: typeof details.reason === 'string' ? details.reason : 'computer_offline',
    ...(typeof details.runtimeId === 'string' ? { runtimeId: details.runtimeId } : {}),
    ...(typeof details.computerName === 'string' ? { computerName: details.computerName } : {}),
    maxWaitSeconds: 86_400,
  }
}

/**
 * The deadline on this computer's clock. The server's clock decides when a send expires; this
 * one may be off by minutes, so the countdown is shifted by the difference the server reported.
 */
export function localDeadline(expiresAt: string, serverNow: string | undefined, now = Date.now()) {
  const server = Date.parse(serverNow ?? '')
  const deadline = Date.parse(expiresAt)

  return Number.isFinite(server) ? deadline + (now - server) : deadline
}
