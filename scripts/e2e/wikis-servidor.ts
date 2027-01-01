// A disposable server with invented accounts, for the installed Desktop of another machine of the
// same run (mexerica-prova-wikis-windows.yml). It listens on this computer only and uses no secret.
import { createServer, request } from 'node:http'
import { join, resolve } from 'node:path'

import { backendEnv } from './backend-env.ts'
import { startBillingStub } from './billing-stub.ts'
import { artifacts, freePorts, signInCode, spawn, stopAll, until } from './processes.ts'
import { initiateReplicaSet, startMongo } from './stack.ts'
import { startStorage } from './storage.ts'

import type { IncomingMessage } from 'node:http'

// Below the ephemeral range, where an outbound connection could hold it (processes.ts).
const FRONT = 19500
const BACKEND = resolve(import.meta.dirname, '../../apps/backend')
const [mongoPort, port, storagePort] = await freePorts(3)
const mongoUri = startMongo(mongoPort)
const fakes = { ...(await startStorage(storagePort)), ...(await startBillingStub()) }

await until('MongoDB to become primary', async () => initiateReplicaSet(mongoUri))
const api = `http://127.0.0.1:${String(port)}`

spawn('backend', ['bun', 'run', 'src/index.ts'], {
  cwd: BACKEND,
  env: {
    ...backendEnv(port, api, mongoUri),
    ...fakes,
    MEXERICA_BOT_STORAGE: 'true',
    MEXERICA_BOT_STORAGE_SHARED: 'true',
    MEXERICA_DRIVE_SERVER_DISK: 'true',
    MEXERICA_BOT_STORAGE_DIR: join(artifacts, 'bot-storage'),
  },
})
await until('the backend to be ready', async () => (await fetch(`${api}/health/ready`)).ok, 120_000)

async function call<T>(method: string, path: string, body?: unknown, token = '') {
  const response = await fetch(api + path, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token && { authorization: `Bearer ${token}` }),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })

  if (!response.ok) throw new Error(`${path} answered ${String(response.status)}`)

  return (await response.json()) as T
}

const used = new Map<string, string>()

async function account(name: string) {
  const email = `${name}-${String(Date.now())}@example.com`

  await call('POST', '/auth/email/request-code', { email })
  await until('the sign-in code to be logged', async () => signInCode(email))
  const code = signInCode(email)!
  const { token } = await call<{ token: string }>('POST', '/auth/email/verify-code', {
    email,
    code,
  })

  used.set(email, code)

  return { email, token }
}

/** An administrator and an editor of the same invented company. */
async function company() {
  const [a, b] = [await account('conta-a'), await account('conta-b')]
  const { team } = await call<{ team: { id: string } }>(
    'POST',
    '/teams',
    { name: 'Loja Piloto' },
    a.token,
  )
  const { invitation } = await call<{ invitation: { id: string } }>(
    'POST',
    `/teams/${team.id}/invitations`,
    { inviteeEmail: b.email, role: 'EDITOR' },
    a.token,
  )

  await call('POST', `/invitations/${invitation.id}/accept`, undefined, b.token)

  return { teamId: team.id, a: a.email, b: b.email }
}

/** The code the app asked for, once it is another than the one used here. */
function newCode(email: string) {
  const code = used.has(email) ? signInCode(email) : undefined

  return { code: code === used.get(email) ? null : (code ?? null) }
}

function forward(incoming: IncomingMessage) {
  const { method, url: path, headers } = incoming

  return request({ host: '127.0.0.1', port, method, path, headers })
}

const front = createServer((incoming, answer) => {
  const url = new URL(incoming.url ?? '/', api)

  if (url.pathname === '/__prova/fim') {
    answer.end('{}')
    void stopAll().finally(() => process.exit(0))

    return
  }
  if (url.pathname.startsWith('/__prova/')) {
    const reply =
      url.pathname === '/__prova/empresa'
        ? company()
        : Promise.resolve(newCode(url.searchParams.get('email') ?? ''))

    reply.then(
      (value) => answer.end(JSON.stringify(value)),
      (error: unknown) => answer.writeHead(500).end(String(error)),
    )

    return
  }
  const onward = forward(incoming)

  onward.on('response', (response) => {
    answer.writeHead(response.statusCode ?? 502, response.headers)
    response.pipe(answer)
  })
  onward.on('error', () => answer.destroy())
  incoming.pipe(onward)
})

front.on('upgrade', (incoming, socket, head) => {
  const onward = forward(incoming)

  onward.on('upgrade', (response, upstream, first) => {
    const lines = Object.entries(response.headers).map(([key, value]) => `${key}: ${String(value)}`)

    socket.write(`HTTP/1.1 101 Switching Protocols\r\n${lines.join('\r\n')}\r\n\r\n`)
    if (first.length) socket.write(first)
    if (head.length) upstream.write(head)
    upstream.pipe(socket).pipe(upstream)
    upstream.on('error', () => socket.destroy())
    socket.on('error', () => upstream.destroy())
  })
  onward.on('response', () => socket.destroy())
  onward.on('error', () => socket.destroy())
  onward.end()
})
front.listen(FRONT, '127.0.0.1', () => console.log('SERVIDOR PRONTO'))
