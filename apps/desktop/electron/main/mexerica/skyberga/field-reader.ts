// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// What is written in one ordinary field, or the selection of a part of it, asked of the executor.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import type { Bounds } from '../../../../../../packages/skyberga/src/v1.3.ts'

/** A step does not wait longer than this for the reading before it. */
export const READ_MS = 400

export type Field = { role: string; bounds: Bounds }
/** A stretch of the text, and the fingerprint of all of it: with any other text nothing is selected. */
export type Part = { at: number; length: number; whole: string }

/** A field grows with what is written in it, but keeps its edge and its width. */
export const sameField = (a: Field, b: Field) =>
  a.role === b.role &&
  Math.abs(a.bounds.x - b.bounds.x) <= 1 &&
  Math.abs(a.bounds.width - b.bounds.width) <= 1 &&
  a.bounds.y < b.bounds.y + b.bounds.height &&
  b.bounds.y < a.bounds.y + a.bounds.height

type Names = { role: string; names: string[] }
type Answer = Partial<Field> & { text?: string; selected?: boolean }

const launch = (executable: string) => ({
  executable,
  child: spawn(executable, ['--field'], { stdio: ['pipe', 'pipe', 'ignore'] }).on(
    'error',
    () => {},
  ),
})

/** One helper that is already open and waits for its only question: opening it is most of the wait. */
let spare: ReturnType<typeof launch> | undefined

export const spareReader = {
  keep(executable: string) {
    if (spare?.executable !== executable || spare.child.exitCode !== null) {
      spareReader.drop()
      spare = launch(executable)
    }

    return spare
  },
  drop() {
    spare?.child.kill('SIGKILL')
    spare = undefined
  },
}

/** Asks the executor about one field. The text only comes after `plain` accepts its names. */
export function askField(
  executable: string,
  request: { pid: number; startTime: string; windowId: number; part?: Part } & Partial<Field>,
  plain: (field: Names) => boolean,
  signal: AbortSignal,
): Promise<Answer | null> {
  if (signal.aborted) return Promise.resolve(null)

  return new Promise((resolve) => {
    const { child } = spareReader.keep(executable)

    spare = undefined
    const lines = createInterface({ input: child.stdout })
    let named = false
    const finish = (answer: Answer | null) => {
      // Closing the lines comes back here with nothing.
      resolve(answer)
      clearTimeout(timer)
      signal.removeEventListener('abort', give)
      lines.close()
      if (child.exitCode === null) child.kill('SIGKILL')
    }
    const give = () => finish(null)
    const timer = setTimeout(give, READ_MS)

    signal.addEventListener('abort', give, { once: true })
    child.once('error', give)
    child.stdin.on('error', give)
    lines.once('close', give)
    lines.on('line', (line) => {
      try {
        const answer = JSON.parse(line)

        if (named) return finish(answer)
        named = true
        if (!plain(answer)) return give()
        child.stdin.write('go\n')
      } catch {
        give()
      }
    })
    child.stdin.write(JSON.stringify(request) + '\n')
  })
}
