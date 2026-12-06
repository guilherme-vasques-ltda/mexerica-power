import { helperAnswer } from './helper.ts'
import { parseCall } from './ops.ts'
import { CallError, failure, NOTES_VERSION, PROTOCOL_VERSION, WRITE_VERSION } from './protocol.ts'

import type { DeviceAppsResult, HelperRequest } from './protocol.ts'
import type { WriteLedger } from './writes.ts'
import type { SocketEvent, SocketLike } from '../../local-runtime/tunnel-client.ts'

type Listener = (event: SocketEvent) => void

export type DeviceAppsDeps = {
  /** Why this computer cannot answer at all, such as not being a Mac; `undefined` when it can. */
  unsupported: () => string | undefined
  run: (request: HelperRequest) => Promise<unknown>
  /** How many calls may run at once before the next one answers `busy`. */
  maxRunning?: number
  /** The writes already run, by idempotency key: one ledger for every stream of the process. */
  writes: WriteLedger
}

const MAX_ID = 200
const DEFAULT_MAX_RUNNING = 4
const NOTES_WRITES = new Set(['create_note', 'append_note', 'delete_note'])
let running = 0
let notesWrites: Promise<unknown> = Promise.resolve()

/** Notes changes run one at a time, each after the one before has finished. */
function runQueued(request: HelperRequest, deps: DeviceAppsDeps): Promise<unknown> {
  if (request.app !== 'notes' || !NOTES_WRITES.has(request.op)) return deps.run(request)
  const next = notesWrites.then(() => deps.run(request))

  notesWrites = next.catch(() => null)

  return next
}

/** A Notes call comes only as version 3, from a backend that knows its rules; any other as 1 or 2. */
const versionFits = (frame: Record<string, unknown>) =>
  frame.app === 'notes'
    ? frame.v === NOTES_VERSION
    : frame.v === PROTOCOL_VERSION || frame.v === WRITE_VERSION

function readFrame(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(raw)

    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** The helper request a frame asks for, or the result that refuses it. */
function requestOf(
  raw: string,
  deps: DeviceAppsDeps,
): { id: string; request: HelperRequest } | DeviceAppsResult {
  const frame = readFrame(raw)

  if (!frame) return failure('', 'invalid', 'the frame is not JSON')
  const id = typeof frame.id === 'string' && frame.id.length <= MAX_ID ? frame.id : ''

  if (frame.t !== 'call') return failure(id, 'invalid', 'expected a call frame')
  if (!versionFits(frame)) return failure(id, 'unsupported', 'unsupported protocol version')
  if (!id) return failure(id, 'invalid', 'id is required')
  const unsupported = deps.unsupported()

  if (unsupported) return failure(id, 'unsupported', unsupported)
  try {
    return { id, request: parseCall(frame) }
  } catch (error) {
    return error instanceof CallError
      ? failure(id, error.code, error.message)
      : failure(id, 'invalid', 'the call could not be read')
  }
}

/** One `call` frame to its one `result` frame. */
export async function answerCall(raw: string, deps: DeviceAppsDeps): Promise<DeviceAppsResult> {
  const parsed = requestOf(raw, deps)

  if ('t' in parsed) return parsed
  const { id, request } = parsed

  if (running >= (deps.maxRunning ?? DEFAULT_MAX_RUNNING))
    return failure(id, 'busy', 'too many calls are running on this computer')
  running += 1
  try {
    const execute = async (asked: HelperRequest): Promise<DeviceAppsResult> => {
      const answer = helperAnswer(await runQueued(asked, deps))

      return answer.ok
        ? { t: 'result', v: 1, id, ok: true, data: answer.data }
        : failure(id, answer.code, answer.message)
    }

    return await deps.writes.run(id, request, execute)
  } catch (error) {
    return error instanceof CallError
      ? failure(id, error.code, error.message)
      : failure(id, 'failed', 'the device helper failed')
  } finally {
    running -= 1
  }
}

/**
 * The `deviceApps` stream: the backend opens it, sends one `call`, gets one `result`, and the
 * stream closes. A second frame on the same stream is ignored.
 */
export class DeviceAppsStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<Listener>>()
  private started = false
  private readonly deps: DeviceAppsDeps

  constructor(deps: DeviceAppsDeps) {
    this.deps = deps
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: Listener): void {
    const listeners = this.listeners.get(type) ?? new Set<Listener>()

    listeners.add(listener)
    this.listeners.set(type, listeners)
  }

  send(data: string): void {
    if (this.readyState !== 1 || this.started) return
    this.started = true
    void answerCall(data, this.deps).then((result) => {
      if (this.readyState !== 1) return
      this.emit('message', { data: JSON.stringify(result) })
      this.close()
    })
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
