// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import {
  allowsActionVia,
  isActionEvidence,
  isActionVia,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { Bounds, SessionMode } from '../../../../../../packages/skyberga/src/v1.2.ts'
import type { DriverResult } from './session-controller.ts'
import { isFreshGeometry } from './geometry.ts'
import type { ControlIdentity } from './control-identity.ts'

type Request = {
  pid: number
  startTime: string
  windowId: number
  mode: SessionMode
  action: 'click' | 'type_text' | 'scroll' | 'paste' | 'keys' | 'live_keys' | 'window_scroll'
  role: string
  controlIdentity?: ControlIdentity
  bounds: Bounds
  button?: string
  text?: string
  direction?: string
  amount?: number
  keys?: string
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
  const child = spawn(executable, [], { stdio: ['pipe', 'pipe', 'ignore'] })
  const discard = () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }
  let finish: (value: DriverResult) => void = () => {}
  let sent = false
  let readiness: (value: { uptime: bigint; receivedAt: number } | null) => void = () => {}
  const failed = () => {
    readiness(null)
    finish('unknown')
  }

  child.once('error', failed)
  child.stdin.on('error', failed)
  child.once('exit', failed)
  const lines = createInterface({ input: child.stdout })
  const clock = await new Promise<{ uptime: bigint; receivedAt: number } | null>((resolve) => {
    const abort = () => readiness(null)
    const timeout = setTimeout(abort, 400)

    readiness = (sample) => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      resolve(sample)
    }
    signal.addEventListener('abort', abort, { once: true })
    lines.once('line', (line) => {
      const match = /^ready (\d{1,20})$/.exec(line)

      readiness(match ? { uptime: BigInt(match[1]!), receivedAt: performance.now() } : null)
    })
    if (signal.aborted) abort()
  })

  if (!clock || !canWrite()) {
    console.log('   dbg executor not ready', !!clock, signal.aborted, expiresAt - performance.now())
    lines.close()
    discard()

    return null
  }

  return {
    child,
    eventTag,
    discard,
    canWrite,
    send(): Promise<DriverResult> {
      if (sent || !canWrite()) return Promise.resolve('not_dispatched')
      sent = true

      return new Promise((resolve) => {
        const sentAt = performance.now()
        const timer = setTimeout(() => { console.log('   dbg executor timed out'); finish('unknown') }, 1500)
        const aborted = () => finish('unknown')

        finish = (result) => {
          clearTimeout(timer)
          lines.close()
          signal.removeEventListener('abort', aborted)
          resolve(result)
        }
        signal.addEventListener('abort', aborted, { once: true })
        lines.once('line', (line) => {
          console.log('   dbg executor', request.action, line, Math.round(performance.now() - sentAt), 'ms')
          try {
            const evidence: unknown = JSON.parse(line)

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
            })
          } catch {
            finish('unknown')
          }
        })
        // The sample predates receipt, so pipe latency can only shorten the deadline.
        const remaining = Math.max(0, Math.floor((expiresAt - clock.receivedAt) * 1_000_000))

        if (!canWrite() || remaining === 0) return finish('not_dispatched')
        child.stdin.write(
          JSON.stringify({
            ...request,
            eventTag,
            deadlineNs: String(clock.uptime + BigInt(remaining)),
          }) + '\n',
        )
      })
    },
  }
}
