// Ensaio descartável: servidor de teste com contas falsas, para os apps de outras máquinas do mesmo run.
import { createServer, request } from 'node:http'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

import { backendEnv } from './backend-env.ts'
import { startBillingStub } from './billing-stub.ts'
import { freePorts, signInCode, spawn, stopAll, until } from './processes.ts'
import { startRedis } from './replicas.ts'
import { initiateReplicaSet, startMongo } from './stack.ts'
import { startStorage } from './storage.ts'

const BACKEND = resolve(import.meta.dirname, '../../apps/backend')
const [mongoPort, port, storagePort] = await freePorts(3)
const mongoUri = startMongo(mongoPort)
const redis = await startRedis()
const fakes = { ...redis, ...(await startStorage(storagePort)), ...(await startBillingStub()) }

await until('MongoDB', async () => initiateReplicaSet(mongoUri))
const api = `http://127.0.0.1:${String(port)}`

spawn('backend', ['bun', 'run', 'src/index.ts'], { cwd: BACKEND, env: { ...backendEnv(port, api, mongoUri), ...fakes } })
await until('backend', async () => (await fetch(`${api}/health/ready`)).ok, 120_000)
const exige = createRequire(resolve(BACKEND, 'package.json'))
const { MongoClient } = exige('mongodb') as typeof import('mongodb')
const ioredis = exige('ioredis') as any
const Redis = ioredis.Redis ?? ioredis.default ?? ioredis
const db = (await new MongoClient(mongoUri).connect()).db('nuphos_e2e')
const [host, sentinel] = redis.ATLAS_REDIS_SENTINELS.split(':')
const cache = new Redis({ sentinels: [{ host, port: Number(sentinel) }], name: 'mymaster' })
const contas = new Map<string, { token: string; userId: string; usado?: string }>()
const chama = async (method: string, path: string, body?: unknown, token = '') => {
  const r = await fetch(api + path, { method, headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, ...(body ? { body: JSON.stringify(body) } : {}) })

  if (!r.ok) throw new Error(`${path} ${String(r.status)} ${await r.text()}`)

  return (await r.json()) as any
}
const acoes: Record<string, (email: string) => Promise<unknown>> = {
  async conta() {
    const email = `ensaio-${String(Date.now())}@example.com`

    await chama('POST', '/auth/email/request-code', { email })
    await until('codigo', async () => signInCode(email))
    const usado = signInCode(email)!
    const { token } = await chama('POST', '/auth/email/verify-code', { email, code: usado })

    const { team } = await chama('POST', '/teams', { name: 'Ensaio' }, token)

    await chama('PUT', '/auth/ai-consent', { version: '2026-11-23', accepted: true }, token)
    await chama('POST', '/agent/bots', { teamId: team.id, title: 'Laranjinha', avatar: '02-leonardo', agentRuntime: 'claude-code' }, token)
    const me = await chama('GET', '/auth/me', undefined, token)

    contas.set(email, { token, userId: me.user?.id ?? me.id, usado })

    return { email }
  },
  async codigo(email) {
    const codigo = signInCode(email)

    return { codigo: codigo === contas.get(email)!.usado ? null : codigo }
  },
  async ocupar(email) {
    const { userId } = contas.get(email)!
    const device = await db.collection('agent_devices').findOne({ userId })

    if (!device) throw new Error('o computador não se registrou')
    const sessionId = `ensaio-ocupado-${userId}`

    await db.collection('agent_conversations').updateOne(
      { userId, sessionId },
      { $set: { runtimeId: `local_${userId}_${device.deviceId}`, title: 'Bot de ensaio', messageCount: 1, lastActiveAt: new Date() }, $setOnInsert: { createdAt: new Date() } },
      { upsert: true },
    )
    await cache.set(`atlas:agentrun-active:${userId}:${sessionId}`, 'ensaio')

    return acoes.estado(email)
  },
  async liberar(email) {
    const { userId } = contas.get(email)!
    const sessionId = `ensaio-ocupado-${userId}`

    await cache.del(`atlas:agentrun-active:${userId}:${sessionId}`)
    await db.collection('agent_conversations').deleteOne({ userId, sessionId })

    return acoes.estado(email)
  },
  async estado(email) {
    const { userId, token } = contas.get(email)!
    const device = await db.collection('agent_devices').findOne({ userId })

    return device ? chama('GET', `/agent/devices/${device.deviceId as string}/desktop-restart`, undefined, token) : { idle: 'sem computador' }
  },
}
const frente = createServer((q, r) => {
  const url = new URL(q.url!, api)

  if (url.pathname.startsWith('/__ensaio/')) {
    const acao = acoes[url.pathname.slice(10)]

    void (acao ? acao(url.searchParams.get('email') ?? '') : Promise.reject(new Error('desconhecida'))).then(
      (v) => r.end(JSON.stringify(v)),
      (e: unknown) => r.writeHead(500).end(String(e)),
    )

    return
  }
  const para = request({ host: '127.0.0.1', port, method: q.method, path: q.url, headers: q.headers }, (a) => {
    r.writeHead(a.statusCode!, a.headers)
    a.pipe(r)
  })

  para.on('error', () => r.destroy())
  q.pipe(para)
})

frente.on('upgrade', (q, socket, head) => {
  const para = request({ host: '127.0.0.1', port, method: q.method, path: q.url, headers: q.headers })

  para.on('upgrade', (a, s, h) => {
    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${Object.entries(a.headers).map(([k, v]) => `${k}: ${String(v)}`).join('\r\n')}\r\n\r\n`)
    if (h.length) socket.write(h)
    if (head.length) s.write(head)
    s.pipe(socket).pipe(s)
    s.on('error', () => socket.destroy())
    socket.on('error', () => s.destroy())
  })
  para.on('response', () => socket.destroy())
  para.on('error', () => socket.destroy())
  para.end()
})
console.log('autoteste', await acoes.conta(''))
frente.listen(39500, '127.0.0.1', () => console.log('SERVIDOR PRONTO'))
if (process.env.TESTAR) {
  const { email } = (await acoes.conta('')) as { email: string }

  console.log(email, await acoes.estado(email))
  await stopAll()
  process.exit(0)
}
