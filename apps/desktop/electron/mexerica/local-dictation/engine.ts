// The process that turns recordings into text (worker.ts): started by the first take and ended
// after a while without one, since the model takes about 1 GB of memory while it is loaded.
export type WorkerRequest = { id: number; wav: Uint8Array }
/** With no `text`, the take could not be read. */
export type WorkerReply = { id: number; text?: string }

/** What is used of Electron's `UtilityProcess`. */
export type EngineProcess = {
  postMessage(message: WorkerRequest): void
  on(event: 'message', listener: (reply: WorkerReply) => void): unknown
  on(event: 'exit', listener: () => void): unknown
  kill(): boolean
}

type Waiting = { resolve: (text: string) => void; reject: (error: Error) => void }

const failed = () => new Error('The speech engine stopped')

export class LocalEngine {
  readonly #start: () => EngineProcess
  readonly #idleMs: number
  #process: EngineProcess | undefined
  #idle: ReturnType<typeof setTimeout> | undefined
  #next = 1
  readonly #waiting = new Map<number, Waiting>()

  constructor(start: () => EngineProcess, idleMs = 5 * 60_000) {
    this.#start = start
    this.#idleMs = idleMs
  }

  transcribe(wav: Uint8Array): Promise<string> {
    clearTimeout(this.#idle)
    const engine = this.#process ?? this.#open()
    const id = this.#next++

    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve, reject })
      engine.postMessage({ id, wav })
    })
  }

  stop(): void {
    clearTimeout(this.#idle)
    this.#process?.kill()
    this.#process = undefined
    for (const { reject } of this.#waiting.values()) reject(failed())
    this.#waiting.clear()
  }

  #open(): EngineProcess {
    const engine = this.#start()

    this.#process = engine
    engine.on('message', ({ id, text }) => {
      const take = this.#waiting.get(id)

      this.#waiting.delete(id)
      if (text === undefined) take?.reject(failed())
      else take?.resolve(text)
      if (this.#waiting.size > 0 || this.#process !== engine) return
      this.#idle = setTimeout(() => this.stop(), this.#idleMs)
      this.#idle.unref()
    })
    engine.on('exit', () => {
      if (this.#process === engine) this.stop()
    })

    return engine
  }
}
