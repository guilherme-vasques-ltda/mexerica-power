// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createHmac, randomBytes } from 'node:crypto'

import { afterAll, beforeAll, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { useLinearIssueWebhook } from '@/lib/test/doubles/linear-issue-webhook'
import { useModels } from '@/lib/test/doubles/models'

let applied = 0
let storedBindingDoc: Record<string, unknown> | null = null

useLinearIssueWebhook({
  applyLinearIssueWebhook: () => {
    applied++

    return Promise.resolve()
  },
})
useModels({
  teamByosBindings: () => ({
    findOne: () => Promise.resolve(storedBindingDoc),
    updateOne: (_filter: unknown, update: { $push?: { linearWorkspaces?: unknown } }) => {
      storedBindingDoc ??= {}
      if (update.$push?.linearWorkspaces) {
        const list = (storedBindingDoc.linearWorkspaces as unknown[] | undefined) ?? []

        storedBindingDoc.linearWorkspaces = [...list, update.$push.linearWorkspaces]
      }

      return Promise.resolve({ modifiedCount: 1, upsertedCount: 0 })
    },
  }),
})

const { linearAppRoutes, persistLinearBinding } = await import('./linear-app')
const SECRET = randomBytes(16).toString('hex')
const original = config.byos.linear.webhookSecret

beforeAll(() => {
  config.byos.linear.webhookSecret = SECRET
})
afterAll(() => {
  config.byos.linear.webhookSecret = original
})

function deliver(webhookTimestamp: number) {
  const body = JSON.stringify({ type: 'Issue', action: 'update', webhookTimestamp })
  const signature = createHmac('sha256', SECRET).update(body).digest('hex')

  return linearAppRoutes.request('/webhook', {
    method: 'POST',
    headers: { 'Linear-Signature': signature, 'Content-Type': 'application/json' },
    body,
  })
}

test('accepts a fresh signed delivery', async () => {
  expect((await deliver(Date.now())).status).toBe(200)
  expect(applied).toBe(1)
})

test('refuses a signed delivery replayed after a minute', async () => {
  applied = 0
  const response = await deliver(Date.now() - 2 * 60_000)

  expect(response.status).not.toBe(200)
  expect(applied).toBe(0)
})

test('persistLinearBinding handles an existing team bindings doc without linearWorkspaces', async () => {
  const teamId = new ObjectId()

  storedBindingDoc = { _id: teamId, gitlabAccounts: [{ id: new ObjectId() }] }
  const result = await persistLinearBinding(
    teamId,
    {
      workspaceId: 'org-1',
      workspaceName: 'Acme',
      organizationUrlKey: 'acme',
      accountId: 'acc-1',
      accountName: 'Admin',
      scope: 'read write',
      encryptedAccessToken: {
        v: 1,
        alg: 'A256GCM',
        keyId: 'k1',
        iv: '',
        authTag: '',
        ciphertext: '',
      },
    },
    { memberAllowList: [], updatedAt: new Date(), updatedBy: 'admin-1' },
  )

  expect(result.workspace_name).toBe('Acme')
  expect(Array.isArray(storedBindingDoc.linearWorkspaces)).toBe(true)
})
