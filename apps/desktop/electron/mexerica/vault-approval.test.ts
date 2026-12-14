import assert from 'node:assert/strict'
import fs from 'node:fs'
import { mock, test } from 'node:test'

import { buildAtlasError } from '../atlas/error.ts'

// Fictional devices and sessions (MEP-539).
const forgotten: string[] = []
const untrusted: string[] = []

mock.module('../account-request.ts', { namedExports: { signedIn: async () => ({ userId: 'u1' }) } })
mock.module('../atlas/client.ts', { namedExports: { call: async () => null } })
mock.module('../vault/vault.ts', {
  namedExports: {
    approve: async () => undefined,
    devices: async () => [],
    forgetDevice: async () => {
      forgotten.push('this')
    },
    loadDevice: async () => null,
  },
})
mock.module('./vault-trust.ts', {
  namedExports: {
    untrust: async (id: string) => {
      untrusted.push(id)
    },
  },
})

const { proofAnswer, vaultApproval } = await import('./vault-approval.ts')

const vector = JSON.parse(
  fs.readFileSync(
    new URL('../../../backend/src/mexerica/vault-approval/proof-vectors.json', import.meta.url),
    'utf8',
  ),
) as Record<string, string>

test('the proof answer matches the server vector', () => {
  assert.equal(
    proofAnswer(
      Buffer.from(vector.devicePrivateKey, 'base64'),
      { challengeId: vector.challengeId, ephemeral: vector.ephemeral, nonce: vector.nonce },
      { userId: vector.userId, deviceId: vector.deviceId },
    ),
    vector.answer,
  )
})

/** The server's routes as the app sees them, with what the test sets. */
function server(over: { announced?: boolean; removal?: unknown } = {}) {
  const calls: string[] = []
  let tied = false
  const call = async (method: string, url: string, body?: { answer?: string }) => {
    calls.push(`${method} ${url}`)
    if (url === '/mexerica-vault/capabilities') return over.announced ? { vaultApproval: 2 } : {}
    if (url.endsWith('/challenge'))
      return { challengeId: vector.challengeId, ephemeral: vector.ephemeral, nonce: vector.nonce }
    if (url === '/vault/devices/proof') {
      tied = body?.answer === vector.answer

      return { deviceId: vector.deviceId }
    }
    if (method === 'DELETE') {
      if (!tied && over.announced)
        throw buildAtlasError('Do this from another device', 'vault_approver_required')

      return over.removal ?? null
    }

    return null
  }

  return {
    calls,
    approval: vaultApproval({
      call: call as never,
      userId: async () => vector.userId,
      device: async () => ({ deviceId: vector.deviceId, privateKey: vector.devicePrivateKey }),
    }),
  }
}

test('asked for another enrolled device, this one proves its key once and asks again', async () => {
  const { approval, calls } = server({ announced: true, removal: { sessionEnded: true } })

  assert.deepEqual(await approval.removeDevice('phone'), { thisDevice: false, sessionEnded: true })
  assert.deepEqual(calls, [
    'DELETE /vault/devices/phone',
    'GET /mexerica-vault/capabilities',
    `POST /vault/devices/${vector.deviceId}/challenge`,
    'POST /vault/devices/proof',
    'DELETE /vault/devices/phone',
  ])
  assert.deepEqual(untrusted, ['phone'])
})

test('a server that does not announce the rule is asked exactly as before', async () => {
  const { approval, calls } = server({ announced: false })
  const act = async () => {
    throw buildAtlasError('Do this from another device', 'vault_approver_required')
  }

  await assert.rejects(approval.withProof(act), /another device/)
  assert.deepEqual(calls, ['GET /mexerica-vault/capabilities'])
  // An older server answers the removal with nothing: nothing is said about sessions.
  assert.deepEqual(await server().approval.removeDevice('phone'), { thisDevice: false })
})

test('the session not ended, and this device leaving, are told apart', async () => {
  const notEnded = server({ removal: { sessionEnded: false } })

  assert.deepEqual(await notEnded.approval.removeDevice('phone'), {
    thisDevice: false,
    sessionEnded: false,
  })
  const self = server({ removal: { sessionEnded: false } })

  assert.deepEqual(await self.approval.removeDevice(vector.deviceId), {
    thisDevice: true,
    sessionEnded: false,
  })
  assert.deepEqual(forgotten, ['this'])
})

test('another error is never answered with a proof', async () => {
  const { approval, calls } = server({ announced: true })

  await assert.rejects(
    approval.withProof(async () => {
      throw buildAtlasError('This is the last device', 'vault_last_enrolled')
    }),
    /last device/,
  )
  assert.deepEqual(calls, [])
})
