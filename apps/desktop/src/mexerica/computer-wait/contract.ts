// MEP-796: a send held on the server for an offline computer, up to 24 hours. Shared by
// Electron and the renderer, so both read the server's answers the same way.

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
  status: 'expired' | 'failed' | 'cancelled'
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
  automaticSend: false
}

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null

/** Only a server that announces version 2 holds sends; anything else keeps the short grace. */
export function announcesComputerWait(capabilities: unknown) {
  const wait = record(record(capabilities)?.computerWait)

  return (
    wait?.version === 2 &&
    wait.maxWaitSeconds === 86_400 &&
    wait.cancel === true &&
    wait.prepareDraft === true
  )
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
