// The Bot's `local_data` tool on this computer (MEP-825): one request and one answer per stream of
// the device tunnel. The server names the person, and a stream for anyone but the one signed in
// here is refused.
import { LocalStream } from '../../main/local-runtime/local-stream.ts'

import { BotDataRefusal, requireValue } from './contract.ts'

import type { LocalRuntimeTunnelStatus } from '../../main/local-runtime/tunnel-protocol.ts'
import type { Account, BotDataHost, Scope } from './host.ts'

const MAX_MESSAGE = 256 * 1024

/** Announces the stream, so the server never offers the tool on a computer without it. */
export const withBotData =
  (status: () => LocalRuntimeTunnelStatus) => (): LocalRuntimeTunnelStatus => ({
    ...status(),
    botDataDevice: true,
  })

export class BotDataDeviceStream extends LocalStream {
  private readonly abort = new AbortController()
  private started = false
  private readonly host: Pick<BotDataHost, 'call'>
  private readonly account: () => Account

  constructor(host: Pick<BotDataHost, 'call'>, account: () => Account) {
    super()
    this.host = host
    this.account = account
  }

  send(input: string | Uint8Array): void {
    if (this.readyState !== 1) return
    if (this.started || typeof input !== 'string' || input.length > MAX_MESSAGE) return this.close()
    this.started = true
    void this.answer(input)
  }

  protected override release(): void {
    this.abort.abort()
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
}
