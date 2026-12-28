// The harness of the runs that need only a real backend and MongoDB: no Desktop, no agent.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { artifacts, freePorts, logPath, signInCode, spawn, stopAll, until } from './processes.ts'
import { initiateReplicaSet, startMongo } from './stack.ts'

import type { ChildProcess } from 'node:child_process'

export type Json = Record<string, any>

// The root has no mongodb package; the backend's is the one the stack under test uses.
const { MongoClient } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')

/** Starts the backend on a database of its own, signs a person in with a team and a chat titled
 *  `title`, runs `scenario`, and exits with whether every check passed. `env` adds to the backend's. */
export async function runOnBareBackend(
  title: string,
  scenario: (bare: Awaited<ReturnType<typeof bareBackend>>) => Promise<void>,
  env: () => Promise<Record<string, string>> = async () => ({}),
): Promise<never> {
  let failed = true

  try {
    console.log(`Artifacts: ${artifacts}`)
    const bare = await bareBackend(title, await env())

    await scenario(bare)
    await bare.mongo.close()
    failed = bare.failed()
  } catch (error) {
    console.error(error)
  } finally {
    await stopAll()
  }
  process.exit(failed ? 1 : 0)
}

async function bareBackend(title: string, extra: Record<string, string>) {
  const name = title.toLowerCase().replaceAll(' ', '_')
  const [mongoPort, backendPort] = await freePorts(2)
  const mongoUri = startMongo(mongoPort)
  const apiUrl = `http://127.0.0.1:${String(backendPort)}`
  let token = ''
  let failed = false

  const startBackend = async (): Promise<ChildProcess> => {
    const child = spawn('backend', ['bun', 'run', 'src/index.ts'], {
      cwd: resolve(import.meta.dirname, '../../apps/backend'),
      env: {
        NODE_ENV: 'development',
        PORT: String(backendPort),
        NUPHOS_JWT_SECRET: 'local-e2e-jwt-secret-not-a-production-credential',
        MONGODB_URI: mongoUri,
        MONGODB_DB: `nuphos_e2e_${name}`,
        ATLAS_REDIS_ENABLED: 'false',
        NUPHOS_DEV_EMAIL_OTP_LOG: 'true',
        NUPHOS_LOCAL_STACK: 'true',
        NUPHOS_BACKEND_URL: apiUrl,
        ...extra,
      },
    })

    await until('the backend to be ready', async () => (await fetch(`${apiUrl}/health/ready`)).ok)

    return child
  }
  const call = async (method: string, path: string, body?: unknown): Promise<Json> => {
    const response = await fetch(apiUrl + path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token && { authorization: `Bearer ${token}` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    const text = await response.text()

    if (!response.ok)
      throw new Error(`${method} ${path} answered ${String(response.status)}: ${text}`)

    return JSON.parse(text) as Json
  }
  const lines = () => readFileSync(logPath('backend'), 'utf8').split('\n')
  const count = (needle: string) => lines().filter((line) => line.includes(needle)).length
  const check = (label: string, ok: boolean, detail = '') => {
    const suffix = detail ? ` (${detail})` : ''

    console.log(`${ok ? 'PASS' : 'FAIL'} ${label}${suffix}`)
    if (!ok) failed = true
  }

  await until('MongoDB to become primary', async () => initiateReplicaSet(mongoUri))
  const backend = await startBackend()
  const email = `e2e-${String(Date.now())}@example.com`

  await call('POST', '/auth/email/request-code', { email })
  await until('the sign-in code', async () => signInCode(email))
  token = (await call('POST', '/auth/email/verify-code', { email, code: signInCode(email) })).token
  const teamId = (await call('POST', '/teams', { name: 'E2E' })).team.id as string
  const userId = (await call('GET', '/auth/me')).id as string
  const mongo = await new MongoClient(mongoUri).connect()
  const db = mongo.db(`nuphos_e2e_${name}`)
  const sessionId = `e2e-${name}-${String(Date.now())}`

  await db.collection('agent_conversations').insertOne({
    sessionId,
    teamId,
    userId,
    title,
    firstMessage: 'hi',
    messageCount: 0,
    createdAt: new Date(),
    lastActiveAt: new Date(),
  })

  return {
    apiUrl,
    token,
    teamId,
    userId,
    sessionId,
    mongo,
    db,
    backend,
    startBackend,
    call,
    lines,
    count,
    check,
    failed: () => failed,
  }
}
