import { spawn } from 'node:child_process'

import { CallError, ERROR_CODES } from './protocol.ts'

import type { DeviceAppsErrorCode, HelperRequest } from './protocol.ts'

export const HELPER_TIMEOUT_MS = 30_000
const MAX_OUTPUT = 8 * 1024 * 1024
const MAX_MESSAGE = 300

export type HelperRun = (request: HelperRequest) => Promise<unknown>

/**
 * Runs the helper once: the request goes in on stdin as JSON, one JSON answer comes back on
 * stdout. No arguments, no shell; what it prints on stderr is dropped, never logged.
 */
export function runHelper(binary: string, request: HelperRequest, timeoutMs = HELPER_TIMEOUT_MS) {
  return new Promise<unknown>((resolve, reject) => {
    const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'ignore'], shell: false })
    const chunks: Buffer[] = []
    let size = 0
    let settled = false
    const finish = (error: CallError | undefined, value?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      if (error) reject(error)
      else resolve(value)
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      finish(new CallError('failed', 'the device did not answer in time'))
    }, timeoutMs)

    child.on('error', () => {
      finish(new CallError('failed', 'the device helper could not start'))
    })
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_OUTPUT) {
        child.kill('SIGKILL')
        finish(new CallError('failed', 'the device answer is too large'))

        return
      }
      chunks.push(chunk)
    })
    child.on('close', () => {
      try {
        finish(undefined, JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        finish(new CallError('failed', 'the device helper stopped without an answer'))
      }
    })
    child.stdin.on('error', () => null)
    child.stdin.end(JSON.stringify(request))
  })
}

const isCode = (value: unknown): value is DeviceAppsErrorCode =>
  ERROR_CODES.includes(value as DeviceAppsErrorCode)

/** The helper's answer as the protocol's `ok`/`data` or a known error code. */
export function helperAnswer(
  answer: unknown,
): { ok: true; data: unknown } | { ok: false; code: DeviceAppsErrorCode; message: string } {
  const value = (typeof answer === 'object' && answer !== null ? answer : {}) as {
    ok?: unknown
    data?: unknown
    error?: { code?: unknown; message?: unknown }
  }

  if (value.ok === true) return { ok: true, data: value.data ?? {} }
  const code = value.error?.code
  const message = value.error?.message

  if (value.ok === false && isCode(code)) {
    return {
      ok: false,
      code,
      message: typeof message === 'string' ? message.slice(0, MAX_MESSAGE) : code,
    }
  }

  return { ok: false, code: 'failed', message: 'the device helper gave an unexpected answer' }
}
