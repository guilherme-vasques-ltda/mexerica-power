// Mexerica: the test server of pi-installed.ts, on this computer only: the real backend with an empty
// database, a simulated AI behind Mexerica AI, one account and one team connector. It uses no key.
import { execFileSync } from 'node:child_process'
import { join, resolve } from 'node:path'

import { backendEnv } from './backend-env.ts'
import { startBillingStub } from './billing-stub.ts'
import { client, must } from './binding-access-scenarios.ts'
import { GATEWAY_URL } from './mexerica-ai-steps.ts'
import { ordersConnector } from './orders-connector.ts'
import { artifacts, freePorts, signInCode, spawn, stop, until } from './processes.ts'
import { grantMexericaAi } from './run-pi-common.ts'
import { initiateReplicaSet, startMongo } from './stack.ts'
import { startStorage } from './storage.ts'

import type { Json } from './run-pi-common.ts'
import type { Stack } from './stack.ts'

const BACKEND = resolve(import.meta.dirname, '../../apps/backend')

export async function startServer(env: Record<string, string> = {}) {
  const [mongoPort, port, storagePort] = await freePorts(3)
  const mongoUri = startMongo(mongoPort)
  const fakes = { ...(await startStorage(storagePort)), ...(await startBillingStub()) }

  await until('MongoDB to become primary', async () => initiateReplicaSet(mongoUri), 2 * 60_000)
  const url = `http://127.0.0.1:${String(port)}`

  const backend = (more: Record<string, string>, folder = BACKEND) =>
    spawn(
      'backend',
      [
        'bun',
        'run',
        '--preload',
        resolve(import.meta.dirname, 'mexerica-ai-stub.ts'),
        'src/index.ts',
      ],
      {
        cwd: folder,
        env: {
          ...backendEnv(port, url, mongoUri),
          ...fakes,
          MEXERICA_AI_GATEWAY: 'true',
          MEXERICA_PI: 'everyone',
          MEXERICA_AI_GATEWAY_URL: GATEWAY_URL,
          MEXERICA_AI_GATEWAY_TOKEN: 'e2e-gateway-token',
          MEXERICA_AI_GATEWAY_ROUTES: 'mexerica-e2e=openrouter/e2e',
          MEXERICA_AI_GATEWAY_ESTIMATE_USD_PER_MTOK: '0:0',
          // Each request of an Agent is hundreds of kilobytes: the day's allowance must hold them all.
          MEXERICA_AI_GATEWAY_DAILY_TOKENS: '1000000000',
          MEXERICA_E2E_AI_LOG: join(artifacts, 'mexerica-ai.jsonl'),
          ...more,
        },
      },
    )
  const ready = () =>
    until(
      'the backend to be ready',
      async () => (await fetch(`${url}/health/ready`)).ok,
      3 * 60_000,
    )
  let child = backend(env)

  await ready()
  /** The same data, with the server started again with other settings, or from another version. */
  const restart = async (more: Record<string, string>, folder?: string) => {
    // A process group cannot be signalled on Windows: its tree is ended by number.
    if (process.platform === 'win32')
      execFileSync('taskkill', ['/F', '/T', '/PID', String(child.pid)], { stdio: 'ignore' })
    else await stop(child)
    await until('the backend to be gone', async () => !(await fetch(url).catch(() => null)))
    child = backend(more, folder)
    await ready()
  }

  const email = `pessoa-${String(Date.now())}@example.com`
  const anonymous = client(url, '')

  await anonymous('POST', '/auth/email/request-code', { email })
  await until('the sign-in code to be logged', async () => signInCode(email))
  const verified = await anonymous('POST', '/auth/email/verify-code', {
    email,
    code: signInCode(email),
  })
  const token = (verified.body as Json).token as string
  const team = await client(url, token)('POST', '/teams', { name: 'Loja Piloto' })

  must(team.status < 300, `the team to be made, got ${team.text}`)
  const teamId = (team.body as Json).team.id as string
  const stack = { apiUrl: url, mongoUri, email, token, teamId } as Stack
  const as = client(url, token)

  grantMexericaAi(stack, email)
  const orders = await ordersConnector()
  const added = await as('POST', `/teams/${teamId}/mcp-servers`, {
    name: 'orders',
    url: orders.url,
  })

  must(added.status === 201, `the connector to be added, got ${added.text}`)
  const form = new FormData()
  const skill =
    '---\nname: e2e-receipt\ndescription: How to write a receipt file\n---\n\nWrite the file receipt.txt with the word SKILL-SAYS-TANGERINE.\n'

  form.set('key', 'skills/e2e-receipt/SKILL.md')
  form.set('file', new File([skill], 'SKILL.md', { type: 'text/markdown' }))
  const saved = await fetch(`${url}/teams/${teamId}/skills/object?scope=team`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}` },
    body: form,
  })

  must(saved.status === 201, `the skill to be saved, got ${await saved.text()}`)

  return { stack, as, restart, orders, connectorId: String((added.body as Json).mcpServer.id) }
}

/** Windows keeps the stores running after the script that started them. */
export function endStores() {
  if (process.platform === 'win32')
    for (const name of ['mongod.exe', 'rustfs.exe', 'bun.exe'])
      try {
        execFileSync('taskkill', ['/F', '/T', '/IM', name], { stdio: 'ignore' })
      } catch {
        // None of that name is left.
      }
}
