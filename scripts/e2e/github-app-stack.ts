// A stack whose backend has a GitHub App, a Task it may use the App's installation from, and
// GitHub's signed webhooks. The run brings the stub of GitHub's API.
import { createHmac, generateKeyPairSync, randomUUID } from 'node:crypto'
import { resolve } from 'node:path'

import { client, must } from './binding-access-scenarios.ts'
import { startStack } from './stack.ts'

const { MongoClient, ObjectId } = (await import(
  resolve(import.meta.dirname, '../../apps/backend/node_modules/mongodb')
)) as typeof import('mongodb')

/** `secret` signs the App's webhooks; `env` adds to the backend's. */
export async function startGithubAppStack(
  githubPort: number,
  secret: string,
  env: Record<string, string> = {},
  options: { boxes?: boolean; preload?: string } = {},
) {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const stack = await startStack({
    redis: true,
    boxes: options.boxes,
    freeBox: options.boxes,
    backendStub: {
      preload: resolve(import.meta.dirname, options.preload ?? 'github-api-stub.ts'),
      env: {
        E2E_GITHUB_API: `http://127.0.0.1:${String(githubPort)}`,
        GITHUB_APP_ID: '1',
        GITHUB_APP_SLUG: 'nuphos-e2e',
        GITHUB_APP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
        GITHUB_APP_WEBHOOK_SECRET: secret,
        ...env,
      },
    },
  })
  const mongo = await new MongoClient(stack.mongoUri).connect()
  const db = mongo.db('nuphos_e2e')
  const id = randomUUID()
  const started = await client(stack.apiUrl, stack.token)('POST', '/agent/chat', {
    id,
    teamId: stack.teamId,
    messages: [
      { id: randomUUID(), role: 'user', parts: [{ type: 'text', text: 'Hi E2E_DELIVERY:start' }] },
    ],
  })

  must(started.status === 200, `chat to start, got ${started.status}`)
  await db
    .collection<{ githubInstallations: Record<string, unknown>[] }>('team_byos_bindings')
    .updateOne(
      { _id: new ObjectId(stack.teamId) },
      {
        $push: {
          githubInstallations: {
            id: new ObjectId(),
            installationId: 77,
            accountLogin: 'acme',
            accountType: 'Organization',
            accountId: 1,
            targetType: 'all',
            createdAt: new Date(),
          },
        },
      },
      { upsert: true },
    )

  /** Delivers `event` about acme/app as GitHub signs it. */
  const deliver = async (event: string, payload: object) => {
    const body = JSON.stringify({
      installation: { id: 77 },
      repository: { id: 34, full_name: 'acme/app' },
      ...payload,
    })
    const signature = createHmac('sha256', secret).update(body).digest('hex')
    const response = await fetch(`${stack.apiUrl}/github-app/webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-GitHub-Event': event,
        'X-GitHub-Delivery': randomUUID(),
        'X-Hub-Signature-256': `sha256=${signature}`,
      },
      body,
      signal: AbortSignal.timeout(60_000),
    })

    must(response.status === 204, `the webhook to be accepted, got ${response.status}`)
  }

  return { mongo, db, id, deliver, stack }
}
