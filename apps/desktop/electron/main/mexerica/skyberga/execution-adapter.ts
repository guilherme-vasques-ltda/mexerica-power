// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint max-lines: ["error", 336] -- One place talks to the helper that writes. */
import { execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import {
  allowsActionVia,
  isActionEvidence,
  isActionVia,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { Action, Bounds, SessionMode } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { DriverResult } from './session-controller.ts'
import { isFreshGeometry } from './geometry.ts'
import type { ControlIdentity } from './control-identity.ts'
import type { DraftCheck } from './step-draft.ts'
import type { Part } from './field-reader.ts'
import type { SeenInput } from './seen/seen-input.ts'

type Request = {
  pid: number
  startTime: string
  windowId: number
  mode: SessionMode
  action:
    | Extract<Action, 'click' | 'type_text' | 'scroll'>
    | 'expand'
    | 'paste'
    | 'keys'
    | 'live_keys'
    | 'window_scroll'
    | 'menu'
    | 'name_text'
    | 'click_seen'
  role: string
  controlIdentity?: ControlIdentity
  draft?: DraftCheck
  /** What has to be selected still, with the same text around it, for anything to be written. */
  chosen?: Part
  bounds: Bounds
  button?: string
  text?: string
  replace?: true
  direction?: string
  amount?: number
  keys?: string
  menu?: string
  seen?: SeenInput['seen']
  /** Where a drag ends. */
  drop?: Bounds
  /** Asked as the request leaves: a key for the keyboard in use would fall in what the person writes. */
  appHasKeyboard?: () => boolean
}

type Clock = { uptime: bigint; receivedAt: number }

/** An executor that says when it is ready, and waits for its one request. */
function launch(executable: string, warm = false) {
  const child = spawn(executable, warm ? ['--warm'] : [], { stdio: ['pipe', 'pipe', 'ignore'] })
  const lines = createInterface({ input: child.stdout })
  const clock = new Promise<Clock | null>((resolve) => {
    const failed = () => resolve(null)

    child.once('error', failed)
    child.stdin.on('error', failed)
    child.once('exit', failed)
    lines.once('line', (line) => {
      const match = /^ready (\d{1,20})$/.exec(line)

      // The line of a spare executor may wait here while the app is busy, which would age its sample.
      // Node and the Windows helper read the same clock, so there the sample is taken now.
      const uptime =
        match && (process.platform === 'win32' ? process.hrtime.bigint() : BigInt(match[1]!))

      resolve(uptime ? { uptime, receivedAt: performance.now() } : null)
    })
  })
  const discard = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }

  return { child, lines, clock, discard, executable, warm }
}

let spare: ReturnType<typeof launch> | undefined

export const spareExecutor = {
  keep(executable: string) {
    if (process.platform === 'win32' || process.platform === 'darwin')
      spare ??= launch(executable, process.platform === 'darwin')
  },
  drop() {
    spare?.discard()
    spare = undefined
  },
}

function takeExecutor(executable: string) {
  if (spare && spare.executable !== executable) spareExecutor.drop()
  if (!spare && process.platform !== 'win32') return launch(executable)
  const ready = spare?.child.exitCode === null ? spare : undefined

  spare = undefined
  const job = ready ?? launch(executable)

  spareExecutor.keep(executable)
  if (job.warm) job.child.stdin.write('clock\n')

  return job
}

/** The X11 helper has no way to read a field back: it takes no `--check-draft`. */
export const readsFields = (executable: string) => !executable.endsWith('.py')

export async function checkNativeDraft(
  executable: string,
  target: Pick<Request, 'pid' | 'startTime' | 'windowId'>,
  draft: DraftCheck,
  keys: string | undefined,
  signal: AbortSignal,
) {
  if (signal.aborted) return false

  return new Promise<boolean>((resolve) => {
    const child = execFile(
      executable,
      ['--check-draft'],
      { encoding: 'utf8', timeout: 750, maxBuffer: 32, signal },
      (error, out) => resolve(!error && !signal.aborted && out === 'match\n'),
    )

    child.stdin?.on('error', () => resolve(false))
    child.stdin?.end(JSON.stringify({ ...target, draft, keys }) + '\n')
  })
}

/** `draft`: the field that was written in. `byCursor`: it is surely the one with the cursor. */
export type MessageFrom = { draft?: DraftCheck; byCursor: boolean; tab?: string }

type ReadAt = Pick<Request, 'pid' | 'startTime' | 'windowId'> & { behind: boolean }

/** What the helper read on the screen. Only this process gets it. */
async function askToRead(executable: string, what: string, asked: object, signal: AbortSignal) {
  if (signal.aborted) return null

  return new Promise<{ text?: unknown; texts?: unknown } | null>((resolve) => {
    const child = execFile(
      executable,
      [what],
      { encoding: 'utf8', timeout: 750, maxBuffer: 256 * 1024, signal },
      (error, out) => {
        if (error || signal.aborted) return resolve(null)
        try {
          resolve(JSON.parse(out) as object)
        } catch {
          resolve(null)
        }
      },
    )

    child.stdin?.on('error', () => resolve(null))
    child.stdin?.end(JSON.stringify(asked) + '\n')
  })
}

/** The text of the message about to go, or null when it was not read. */
export async function readNativeMessage(
  executable: string,
  target: ReadAt,
  from: MessageFrom,
  signal: AbortSignal,
) {
  const read = await askToRead(executable, '--read-message', { ...target, ...from }, signal)

  return typeof read?.text === 'string' ? read.text : null
}

/** The texts of these fields, all from one look at the page, or null when any was not read. */
export async function readNativeFields(
  executable: string,
  target: ReadAt,
  drafts: readonly DraftCheck[],
  signal: AbortSignal,
) {
  const read = await askToRead(executable, '--read-fields', { ...target, drafts }, signal)
  const texts: unknown[] = Array.isArray(read?.texts) ? read.texts : []

  return texts.length === drafts.length && texts.every((text) => typeof text === 'string')
    ? texts
    : null
}

export function verifyNativeAction(
  action: 'click' | 'type_text' | 'scroll',
  result: Extract<DriverResult, object>,
): Extract<DriverResult, object> {
  if (result.verification !== 'verified') return result

  const { observedSummary, via } = result.evidence
  const compatible =
    action === 'type_text'
      ? observedSummary === 'value_changed'
      : action === 'scroll'
        ? observedSummary === 'state_changed'
        : observedSummary === 'focus_changed' ||
          observedSummary === 'selection_changed' ||
          observedSummary === 'state_changed' ||
          observedSummary === 'window_changed'

  return compatible && result.evidence.verified === true
    ? result
    : {
        verification: 'unknown',
        evidence: { via, verified: false, observedSummary: 'unconfirmed' },
      }
}

export async function prepareNativeExecution(
  executable: string,
  request: Request,
  expiresAt: number,
  signal: AbortSignal,
) {
  function canWrite() {
    return !signal.aborted && isFreshGeometry(expiresAt, performance.now())
  }
  if (!canWrite()) return null
  const eventTag = randomBytes(6).readUIntBE(0, 6) || 1
  const { child, lines, discard, clock: started } = takeExecutor(executable)
  let finish: (value: DriverResult) => void = () => {}
  let sent = false
  const failed = () => finish('unknown')

  child.once('error', failed)
  child.stdin.on('error', failed)
  child.once('exit', failed)
  const clock = await new Promise<Clock | null>((resolve) => {
    const abort = () => readiness(null)
    const timeout = setTimeout(abort, 400)
    const readiness = (sample: Clock | null) => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      resolve(sample)
    }

    signal.addEventListener('abort', abort, { once: true })
    void started.then(readiness)
    if (signal.aborted) abort()
  })

  if (!clock || !canWrite()) {
    lines.close()
    discard()

    return null
  }

  return {
    child,
    eventTag,
    discard,
    canWrite,
    /** `still` is asked with the control already in the executor's hand, right before it is used. */
    send(still?: () => Promise<boolean>): Promise<DriverResult> {
      if (sent || !canWrite()) return Promise.resolve('not_dispatched')
      sent = true

      return new Promise((resolve) => {
        // A long text goes in parts of 20 letters and of one line break, and the field is read before
        // each one.
        const rows = (request.text ?? '').split('\n')
        const parts = rows.reduce((sum, row) => sum + Math.ceil(row.length / 20), rows.length - 2)
        const timer = setTimeout(
          () => finish('unknown'),
          (request.seen ? 4000 : 1500) + Math.max(0, parts) * 250,
        )
        const aborted = () => finish('unknown')

        finish = (result) => {
          clearTimeout(timer)
          lines.close()
          signal.removeEventListener('abort', aborted)
          resolve(result)
        }
        signal.addEventListener('abort', aborted, { once: true })
        const answered = (line: string) => {
          try {
            const { closed, ...evidence } = JSON.parse(line) as Record<string, unknown>

            if (line.length > 256 || !isActionEvidence(evidence)) return finish('unknown')
            // The executor names how it acted. Without that it refused before writing anything.
            if (!('via' in evidence))
              return finish(evidence.verified === false ? 'not_dispatched' : 'unknown')
            const { verified, observedSummary, via } = evidence

            if (
              verified === undefined ||
              !isActionVia(via) ||
              !allowsActionVia(request.mode, via) ||
              (verified && !observedSummary)
            )
              return finish('unknown')
            finish({
              evidence: { verified, via, observedSummary },
              verification: verified ? 'verified' : 'unknown',
              ...(verified && closed === true && { closed }),
            })
          } catch {
            finish('unknown')
          }
        }

        lines.once('line', (line) => {
          if (!still || line !== 'held') return answered(line)
          lines.once('line', answered)
          void still()
            .catch(() => false)
            .then((same) => child.stdin.write(same && canWrite() ? 'go\n' : 'no\n'))
        })
        // The sample predates receipt, so pipe latency can only shorten the deadline.
        const remaining = Math.max(0, Math.floor((expiresAt - clock.receivedAt) * 1_000_000))

        if (!canWrite() || remaining === 0) return finish('not_dispatched')
        child.stdin.write(
          JSON.stringify({
            ...request,
            ...(still && { hold: true }),
            appHasKeyboard: request.appHasKeyboard?.(),
            eventTag,
            deadlineNs: String(clock.uptime + BigInt(remaining)),
          }) + '\n',
        )
      })
    },
  }
}
