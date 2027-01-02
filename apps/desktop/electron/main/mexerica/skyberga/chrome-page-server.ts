import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'

import {
  exportPagePublicKey,
  importPagePublicKey,
} from '../../../../shared/mexerica/skyberga-chrome-wire.ts'
import { isRecord, opaque } from '../../../../shared/mexerica/chrome-wire-values.ts'
import { body, cors, LOOPBACK, reply, requestAllowed } from '../chrome-agent/bridge-http.ts'
import { matchesSecret } from '../chrome-agent/pairing.ts'
import { chromePageExchange } from './chrome-page-exchange.ts'

import type {
  PageCryptoKey,
  PageWireScope,
  SignedPageMessage,
} from '../../../../shared/mexerica/skyberga-chrome-wire.ts'
import type { IncomingMessage, ServerResponse } from 'node:http'

const PAIR = '/v1/page/pair'
const POLL = '/v1/page/poll'
const ANSWER = '/v1/page/answer'
const DISCONNECT = '/v1/page/disconnect'
const PATHS = new Set([PAIR, POLL, ANSWER, DISCONNECT])
const INVITE_MS = 60_000
const token = () => randomBytes(32).toString('base64url')

type Pair = { token: string; installation: string; key: PageCryptoKey }
type Invite = { token: string; deadline: number; approve: () => Promise<boolean> }
type Exchange = ReturnType<typeof chromePageExchange>
type Work = { exchange: Exchange; allowed: () => boolean }

export async function chromePageServer(
  keys: { publicKey: PageCryptoKey; privateKey: PageCryptoKey },
  disconnected: () => void = () => {},
  idlePollMs = 4500,
) {
  const publicKey = await exportPagePublicKey(keys.publicKey)
  let port = 0
  let invitation: Invite | undefined
  let generation = 0
  let paired: Pair | undefined
  let work: Work | undefined
  let waiter:
    { paired: Pair; res: ServerResponse; finish: (wire?: SignedPageMessage) => void } | undefined
  let closed = false
  const uncertain = new Set<string>()

  const stop = () => {
    work?.exchange.close()
    work = undefined
  }
  const unpair = () => {
    generation++
    invitation = undefined
    paired = undefined
    waiter?.finish()
    stop()
  }

  async function pair(req: IncomingMessage, res: ServerResponse) {
    const expected = invitation
    const epoch = generation
    const raw = await body(req)

    if (
      !expected ||
      expected !== invitation ||
      expected.deadline <= performance.now() ||
      !isRecord(raw) ||
      raw.version !== 1 ||
      !opaque(raw.installation) ||
      !matchesSecret(raw.secret, expected.token)
    )
      return reply(res, 403)
    invitation = undefined
    const key = await importPagePublicKey(raw.publicKey)
    const current = () =>
      generation === epoch && !res.destroyed && expected.deadline > performance.now()

    if (!key || !current() || !(await expected.approve()) || !current()) return reply(res, 403)
    stop()
    waiter?.finish()
    paired = { installation: raw.installation, token: token(), key }

    return reply(res, 200, { version: 1, token: paired.token, publicKey })
  }

  function next() {
    if (!work?.allowed()) stop()

    return work?.exchange.poll()
  }

  function wake() {
    if (!waiter || waiter.res.destroyed || waiter.paired !== paired) return
    const wire = next()

    if (wire) waiter.finish(wire)
  }

  function poll(req: IncomingMessage, res: ServerResponse, owner: Pair) {
    req.resume()
    if (waiter) return reply(res, 409)
    const wire = next()

    if (wire) return reply(res, 200, wire)
    const finish = (ready?: SignedPageMessage) => {
      clearTimeout(idle)
      res.removeListener('close', close)
      waiter = undefined
      if (ready) reply(res, 200, ready)
      else reply(res, 204)
    }
    const close = () => finish()
    const idle = setTimeout(close, idlePollMs)

    waiter = { paired: owner, res, finish }
    res.once('close', close)
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    if (closed || !requestAllowed(req, port, PATHS)) return reply(res, 403)
    cors(res)
    if (req.method === 'OPTIONS') return reply(res, 204)
    if (req.method !== 'POST' || req.headers['content-type'] !== 'application/json')
      return reply(res, 400)
    if (req.url === PAIR) {
      req.socket.setTimeout(INVITE_MS)

      return await pair(req, res)
    }
    const presented = req.headers.authorization?.match(/^Bearer ([\w-]{43})$/u)?.[1]

    if (!paired || !matchesSecret(presented, paired.token)) return reply(res, 403)
    if (req.url === DISCONNECT) {
      unpair()
      res.once('finish', disconnected)

      return reply(res, 204)
    }
    if (req.url === POLL) return poll(req, res, paired)
    const active = work

    if (!active?.allowed()) {
      stop()

      return reply(res, 204)
    }
    const packet = await body(req)
    const allowed = () => work === active && active.allowed()
    const accepted = allowed() && (await active.exchange.answer(packet, allowed))

    return reply(res, accepted ? 204 : 409)
  }

  const server = createServer(
    { headersTimeout: 5000, requestTimeout: 6000, maxHeaderSize: 4096 },
    (req, res) => {
      void handle(req, res).catch(() => reply(res, 400))
    },
  )

  server.maxConnections = 8
  server.keepAliveTimeout = 1000
  server.setTimeout(8000, (socket) => socket.destroy())
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, LOOPBACK, () => {
      const address = server.address()

      if (!address || typeof address === 'string') {
        server.close()
        reject(new Error('Chrome page bridge did not open'))

        return
      }
      port = address.port
      resolve()
    })
  })

  return {
    invite(approve: Invite['approve']) {
      if (closed) return null
      generation++
      const secret = token()

      invitation = { token: secret, deadline: performance.now() + INVITE_MS, approve }

      return { port, secret, expiresAt: Date.now() + INVITE_MS }
    },
    begin(
      scope: Omit<PageWireScope, 'kind' | 'installation'>,
      allowed: () => boolean,
      ready?: () => void,
    ) {
      if (closed || !paired || !allowed() || uncertain.size >= 1024) return null
      stop()
      if (uncertain.has(scope.request)) return null
      const exchange = chromePageExchange(
        { ...scope, installation: paired.installation },
        keys.privateKey,
        paired.key,
        () => {
          wake()
          ready?.()
        },
        () => uncertain.add(scope.request),
      )

      work = { exchange, allowed }

      return exchange
    },
    stop,
    unpair,
    close() {
      closed = true
      unpair()
      server.close()
      server.closeAllConnections()
    },
  }
}
