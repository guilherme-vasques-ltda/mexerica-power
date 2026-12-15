import { createServer } from 'node:http'

import { isRecord } from '../../../../src/mexerica/chrome-agent/arguments.ts'

import { body, cors, LOOPBACK, reply, requestAllowed } from './bridge-http.ts'
import { ChromePairing, matchesSecret } from './pairing.ts'
import { ChromeSession } from './sessions.ts'

import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { PairingInvite } from '../../../../src/mexerica/chrome-agent/contract.ts'

type PairConsent = (origins: readonly string[]) => Promise<boolean>
type Wake = ConstructorParameters<typeof ChromeSession>[1]

export class ChromeBridge {
  private server?: Server
  private starting?: Promise<number>
  private port = 0
  private active?: ChromeSession
  private readonly pairing = new ChromePairing()
  private approve?: PairConsent
  private timer?: ReturnType<typeof setInterval>
  private inflight = 0
  private requests = 0
  private requestWindow = 0
  private advertised = false

  private readonly changed: () => void
  private readonly wake: Wake

  constructor(changed: () => void, wake: Wake) {
    this.changed = changed
    this.wake = wake
  }

  get session(): ChromeSession | undefined {
    return this.active?.connected() ? this.active : undefined
  }

  async invite(approve: PairConsent): Promise<PairingInvite> {
    const port = await (this.port ||
      (this.starting ??= this.start().finally(() => {
        this.starting = undefined
      })))

    if (!this.server || !this.port) throw new Error('Chrome bridge closed')
    this.approve = approve

    return this.pairing.issue(port)
  }

  cancelInvite(): void {
    this.pairing.clear()
    this.approve = undefined
  }

  disconnect(): void {
    this.cancelInvite()
    this.active?.release()
    this.active = undefined
    this.refresh()
  }

  close(): void {
    this.disconnect()
    clearInterval(this.timer)
    this.server?.close()
    this.server?.closeAllConnections()
    this.server = undefined
    this.port = 0
  }

  private refresh(): void {
    if (this.active?.expired()) {
      this.active.release()
      this.active = undefined
    }
    this.active?.prune()
    const connected = Boolean(this.session)

    if (connected === this.advertised) return
    this.advertised = connected
    this.changed()
  }

  private async start(): Promise<number> {
    const server = createServer(
      { headersTimeout: 5000, requestTimeout: 6000, maxHeaderSize: 4096 },
      (req, res) => void this.handle(req, res),
    )

    server.maxConnections = 16
    server.keepAliveTimeout = 1000
    server.setTimeout(8000, (socket) => socket.destroy())
    this.server = server

    return await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, LOOPBACK, () => {
        const address = server.address()

        if (!address || typeof address === 'string' || this.server !== server) {
          server.close()
          reject(new Error('Chrome bridge closed'))

          return
        }
        this.port = address.port
        this.timer = setInterval(() => this.refresh(), 250)
        this.timer.unref()
        resolve(this.port)
      })
    })
  }

  private rateAllowed(): boolean {
    const now = Date.now()

    if (now - this.requestWindow >= 1000) {
      this.requestWindow = now
      this.requests = 0
    }

    return ++this.requests <= 60 && this.inflight < 8
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!requestAllowed(req, this.port)) return reply(res, 403)
    cors(res)
    if (!this.rateAllowed()) return reply(res, 429)
    if (req.method === 'OPTIONS') return reply(res, 204)
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return reply(res, 400)
    this.inflight++
    try {
      const raw = await body(req)

      if (req.url === '/v1/pair') {
        req.socket.setTimeout(60_000)
        const approve = this.approve
        const pairing = approve && (await this.pairing.consume(raw, approve))

        if (!pairing || res.destroyed) return reply(res, 403)
        this.approve = undefined
        this.active?.release()
        this.active = new ChromeSession(pairing, this.wake)

        return reply(res, 200, pairing)
      }
      this.refresh()
      const session = this.active
      const token = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1]

      if (!session || !matchesSecret(token, session.pairing.token)) return reply(res, 403)
      if (!isRecord(raw) || raw.version !== 1) return reply(res, 400)
      if (req.url === '/v1/poll') {
        const abort = new AbortController()

        res.once('close', () => abort.abort())
        const pending = session.poll(abort.signal)

        this.refresh()
        const poll = await pending

        return reply(res, poll ? 200 : 409, poll)
      }
      if (req.url === '/v1/disconnect') {
        this.disconnect()

        return reply(res, 204)
      }
      const accepted = req.url === '/v1/result' ? session.result(raw) : session.event(raw)

      return reply(res, accepted ? 204 : 409)
    } catch {
      reply(res, 400)
    } finally {
      this.inflight--
    }
  }
}
