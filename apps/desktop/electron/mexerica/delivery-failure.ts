const AI_BUSY = 'runtime_not_accepting_message'

/** A refusal or a lost connection (`status` 0) from the server or the file store. */
export class DeliveryFailure extends Error {
  readonly status: number
  readonly code?: string

  constructor(status: number, code?: string) {
    super(code ?? `HTTP ${String(status)}`)
    this.status = status
    this.code = code
  }

  /** The AI takes no message now (MEP-1866), so the server kept nothing of this one. */
  get busy() {
    return this.status === 409 && this.code === AI_BUSY
  }

  /** Whether the same request may work later without its person doing anything. */
  get passing() {
    return (
      [0, 401, 408, 425, 429].includes(this.status) ||
      this.status >= 500 ||
      this.code === 'send_in_progress'
    )
  }
}

/**
 * What the server refused. An agent of this computer it does not see is on its way back, as after its
 * program is updated, so the message waits as it does for a busy AI.
 */
export const refusedDelivery = (status: number, code: string | undefined, agentHere: boolean) =>
  new DeliveryFailure(status, agentHere && code === 'runtime_offline' ? AI_BUSY : code)
