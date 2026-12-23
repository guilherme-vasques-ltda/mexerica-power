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
    return this.status === 409 && this.code === 'runtime_not_accepting_message'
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
