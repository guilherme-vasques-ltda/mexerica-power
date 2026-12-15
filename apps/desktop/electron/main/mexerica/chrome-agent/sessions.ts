import { randomUUID } from 'node:crypto'

import { isRecord, validChromeArgs } from '../../../../src/mexerica/chrome-agent/arguments.ts'
import {
  CHROME_ERRORS,
  CONTROL_IDLE_MS,
  DISCONNECT_MS,
} from '../../../../src/mexerica/chrome-agent/contract.ts'
import { allowedWebUrl } from '../../../mexerica/cua-browser-policy.ts'

import type {
  ChromeCommand,
  ChromeReply,
  ChromeTool,
  PairResponse,
} from '../../../../src/mexerica/chrome-agent/contract.ts'
import type { CuaCall } from '../../local-runtime/cua-host.ts'

export const POLL_MS = 4500
const DEADLINE_MS = 8000

type Lease = {
  id: string
  session: string
  turn?: string
  team?: string
  expiresAt: number
  gate: () => boolean
  handBack?: string
}
type Pending = { command: ChromeCommand; delivered: boolean; finish: (reply: ChromeReply) => void }
type Poll = { command?: ChromeCommand; leaseId?: string }
const error = (code: string): ChromeReply => ({ ok: false, code })

export class ChromeSession {
  private lastPoll?: number
  private sequence = 0
  private lease?: Lease
  private pending?: Pending
  private waiter?: (poll: Poll) => void

  readonly pairing: PairResponse
  private readonly wake: (lease: Lease, tab: string) => void

  constructor(pairing: PairResponse, wake: (lease: Lease, tab: string) => void) {
    this.pairing = pairing
    this.wake = wake
  }

  connected(now = Date.now()): boolean {
    return (
      this.lastPoll !== undefined &&
      now < this.pairing.expiresAt &&
      now - this.lastPoll < DISCONNECT_MS
    )
  }

  expired(now = Date.now()): boolean {
    return now >= this.pairing.expiresAt || (this.lastPoll !== undefined && !this.connected(now))
  }

  release(): void {
    this.lease = undefined
    this.pending?.finish(error('CANCELLED'))
    this.waiter?.({})
  }

  prune(): void {
    if (this.lease && (this.lease.expiresAt <= Date.now() || !this.lease.gate())) this.release()
  }

  async poll(signal: AbortSignal): Promise<Poll | undefined> {
    if (this.expired() || this.waiter || signal.aborted) return undefined
    this.lastPoll = Date.now()
    this.prune()
    const immediate = this.next()

    if (immediate.command) return immediate

    return await new Promise((resolve) => {
      const finish = (poll?: Poll) => {
        signal.removeEventListener('abort', abort)
        clearTimeout(timer)
        this.waiter = undefined
        resolve(poll)
      }
      const abort = () => finish()
      const timer = setTimeout(() => finish(this.next()), POLL_MS)

      this.waiter = finish
      signal.addEventListener('abort', abort, { once: true })
    })
  }

  private next(): Poll {
    const pending = this.pending

    if (!pending || pending.delivered) return { leaseId: this.lease?.id }
    pending.delivered = true

    return { command: pending.command, leaseId: this.lease?.id }
  }

  stopFor(session: string): void {
    if (this.lease?.session === session) this.release()
  }

  async command(
    tool: ChromeTool,
    call: CuaCall,
    signal: AbortSignal,
    gate: () => boolean,
  ): Promise<ChromeReply> {
    const args = call.arguments ?? {}

    if (signal.aborted) return error('CANCELLED')
    if (!this.connected()) return error('UNAVAILABLE')
    if (!validChromeArgs(tool, args)) return error('ACCESS_DENIED')
    if (
      'url' in args &&
      (typeof args.url !== 'string' || !allowedWebUrl(this.pairing.policy, args.url))
    )
      return error('ACCESS_DENIED')
    this.prune()
    if (
      this.pending ||
      (this.lease &&
        (this.lease.session !== call.session ||
          (this.lease.turn !== undefined && this.lease.turn !== call.turn)))
    )
      return error('PROFILE_BUSY')
    if (this.lease?.handBack) return error('FOCUS_REQUIRED')
    const lease = this.lease ?? {
      id: randomUUID(),
      session: call.session,
      turn: call.turn,
      team: call.team,
      expiresAt: 0,
      gate,
    }

    lease.turn = call.turn
    lease.gate = gate
    lease.expiresAt = Date.now() + CONTROL_IDLE_MS
    this.lease = lease
    const command = {
      version: 1,
      id: randomUUID(),
      connectionId: this.pairing.connectionId,
      session: call.session,
      turn: call.turn,
      leaseId: lease.id,
      sequence: ++this.sequence,
      deadline: Date.now() + DEADLINE_MS,
      tool,
      arguments: args,
    } as ChromeCommand

    return await new Promise((resolve) => {
      const finish = (reply: ChromeReply) => {
        clearTimeout(timer)
        signal.removeEventListener('abort', abort)
        this.pending = undefined
        resolve(reply)
      }
      const abort = () => this.release()
      const timer = setTimeout(abort, DEADLINE_MS)

      this.pending = { command, finish, delivered: false }
      signal.addEventListener('abort', abort, { once: true })
      if (this.waiter) this.waiter(this.next())
    })
  }

  result(raw: unknown): boolean {
    const pending = this.pending

    if (!isRecord(raw) || !pending?.delivered || pending.command.deadline <= Date.now())
      return false
    const { command } = pending

    if (
      raw.version !== 1 ||
      raw.connectionId !== command.connectionId ||
      raw.leaseId !== command.leaseId ||
      raw.sequence !== command.sequence ||
      raw.id !== command.id
    )
      return false
    if (raw.ok === false && typeof raw.code === 'string' && CHROME_ERRORS.has(raw.code)) {
      pending.finish(error(raw.code))

      return true
    }
    if (raw.ok !== true) return false
    if (command.tool === 'chrome_show' && this.lease) this.lease.handBack = command.arguments.tab
    pending.finish({ ok: true, data: raw.data })

    return true
  }

  event(raw: unknown): boolean {
    if (!isRecord(raw) || raw.version !== 1) return false
    if (raw.type === 'stop') {
      this.release()

      return true
    }
    const lease = this.lease

    if (
      raw.type !== 'hand-back' ||
      !lease ||
      raw.leaseId !== lease.id ||
      !lease.handBack ||
      raw.tab !== lease.handBack ||
      lease.expiresAt <= Date.now()
    )
      return false
    const tab = lease.handBack

    lease.handBack = undefined
    lease.turn = undefined
    lease.expiresAt = Date.now() + CONTROL_IDLE_MS
    this.wake(lease, tab)

    return true
  }
}
