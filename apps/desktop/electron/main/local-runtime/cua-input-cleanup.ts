// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export type ReleaseCuaInput = () => void | Promise<void>

type InputRecovery = {
  release: ReleaseCuaInput
  reaped: boolean
  attempt?: Promise<boolean>
  firstAttempt: Promise<void>
}

/** Physical input is shared by every conversation, including across host replacement. */
export class CuaInputCleanup {
  private readonly pending = new Set<InputRecovery>()

  get blocked(): boolean {
    return this.pending.size > 0
  }

  begin(release: InputRecovery['release'] = () => {}): () => Promise<boolean> {
    let finish!: () => void
    const firstAttempt = new Promise<void>((resolve) => {
      finish = resolve
    })
    const recovery: InputRecovery = { release, reaped: false, firstAttempt }

    this.pending.add(recovery)

    return async () => {
      recovery.reaped = true
      try {
        return await this.attempt(recovery)
      } finally {
        finish()
      }
    }
  }

  async recover(): Promise<boolean> {
    await Promise.all(
      [...this.pending].filter((entry) => entry.reaped).map((entry) => this.attempt(entry)),
    )

    return !this.blocked
  }

  /** A controller shutting down must let interrupted children be reaped and cleaned up first. */
  async settle(): Promise<void> {
    await Promise.all([...this.pending].map((entry) => entry.firstAttempt))
  }

  private attempt(entry: InputRecovery): Promise<boolean> {
    entry.attempt ??= Promise.resolve()
      .then(() => entry.release())
      .then(
        () => {
          this.pending.delete(entry)

          return true
        },
        () => false,
      )
      .finally(() => {
        entry.attempt = undefined
      })

    return entry.attempt
  }
}

export const cuaInputCleanup = new CuaInputCleanup()
export const CUA_INPUT_BLOCKED =
  'Computer Use is paused because native input cleanup could not be confirmed.'
