/** One thing the person said, whole, as the ledger placed it (turns.ts). */
export type Utterance = {
  text: string
  /** When its first audio reached the server; NaN when the provider gave no offsets. */
  startedAt: number
  endedAt: number
  /** Every piece had a start and an end the server could place, and nothing followed it. */
  endProven: boolean
  /** Some of it came while the operator was talking: maybe the speaker's own echo. */
  overlapped: boolean
  /** Said over the operator, in words the operator itself said: its voice heard again. */
  echo: boolean
  /** Its last piece came while the operator was talking. */
  over: boolean
  /** Counts every utterance; a task answers only the latest. */
  revision: number
}
