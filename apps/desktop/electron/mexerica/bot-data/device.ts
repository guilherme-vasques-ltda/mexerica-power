// The Bot's `local_data` tool on this computer (MEP-825): one request and one answer per stream of
// the device tunnel. The server names the person, and a stream for anyone but the one signed in
// here is refused.
import { BotDataRefusal, requireValue } from './contract.ts'

import type { SocketEvent, SocketLike } from '../../main/local-runtime/tunnel-streams.ts'
import type { LocalRuntimeTunnelStatus } from '../../main/local-runtime/tunnel-protocol.ts'
import type { Account, BotDataHost, Scope } from './host.ts'

const MAX_MESSAGE = 256 * 1024

/** Announces the stream, so the server never offers the tool on a computer without it. */
export const withBotData =
  (status: () => LocalRuntimeTunnelStatus) => (): LocalRuntimeTunnelStatus => ({
    ...status(),
    botDataDevice: true,
  })

export class BotDataDeviceStream implements SocketLike {
  readyState = 0
  private readonly listeners = new Map<string, Set<(event: SocketEvent) => void>>()
  private readonly abort = new AbortController()
  private started = false
  private readonly host: Pick<BotDataHost, 'call'>
  private readonly account: () => Account

  constructor(host: Pick<BotDataHost, 'call'>, account: () => Account) {
    this.host = host
    this.account = account
    queueMicrotask(() => {
      if (this.readyState !== 0) return
      this.readyState = 1
      this.emit('open', {})
    })
  }

  addEventListener(type: string, listener: (event: SocketEvent) => void): void {
    const set = this.listeners.get(type) ?? new Set()

    set.add(listener)
    this.listeners.set(type, set)
  }

  send(input: string | Uint8Array): void {
    if (this.readyState !== 1) return
    if (this.started || typeof input !== 'string' || input.length > MAX_MESSAGE) return this.close()
    this.started = true
    void this.answer(input)
  }

  close(): void {
    if (this.readyState === 3) return
    this.readyState = 3
    this.abort.abort()
    this.emit('close', { code: 1000 })
    this.listeners.clear()
  }

  private async answer(input: string) {
    let message: Record<string, unknown>

    try {
      const { owner, scope, request } = JSON.parse(input) as {
        owner: string
        scope: Scope
        request: unknown
      }

      requireValue(owner && owner === this.account()?.owner)
      message = { result: await this.host.call(scope, request, this.abort.signal) }
    } catch (error) {
      message = {
        error: error instanceof BotDataRefusal ? error.message : 'Local data unavailable',
      }
    }
    if (this.readyState !== 1) return
    this.emit('message', { data: JSON.stringify(message) })
    this.close()
  }

  private emit(type: string, event: SocketEvent): void {
    for (const listener of this.listeners.get(type) ?? []) listener(event)
  }
}
