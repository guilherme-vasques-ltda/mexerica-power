// The install code through the signed private entry, against a real database, with a fictitious
// confirmation in the place of the passkey the server cannot ask for yet.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { redeemEnrollment } from '../cloud-agent/enrollment'
import { agentMachines } from '../cloud-agent/store'
import { registerMachine } from '../cloud-stock/machines'
import { stockMachines } from '../cloud-stock/store'

import { createGestaoApp } from './app'
import { KEY, NOW, OWNER_TOKEN, signedRequest } from './app-test-support'
import { gestaoAudit } from './audit'
import { authorizeGestao } from './authorize'
import { NonceMemory } from './channel'

import type { GestaoAuditEntry } from './audit'
import type { GestaoRole } from './contract'
import type { ConfirmEnrollment } from './stock-enroll'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const OPERATOR = 'op-enroll-test'
const PUBLIC_KEY = 'k'.repeat(43)

function entry(role: GestaoRole, confirmEnrollment?: ConfirmEnrollment) {
  const records: GestaoAuditEntry[] = []
  const { app } = createGestaoApp({
    settings: () => ({ origin: 'https://panel.example.test', channelKeys: [KEY] }),
    authorize: (token, at) =>
      authorizeGestao(token, at, {
        findSession: () => Promise.resolve({ id: 's1', userId: 'u1', passkeyAt: NOW }),
        findOperator: () => Promise.resolve({ id: OPERATOR, userId: 'u1', role }),
        touchSession: () => Promise.resolve({} as never),
      }),
    record: (record) => {
      records.push(record)

      return Promise.resolve()
    },
    nonces: new NonceMemory(),
    claimNonce: () => Promise.resolve('claimed'),
    now: () => NOW,
    data: { stock: { confirmEnrollment } },
  })
  const enroll = async (body: object) => {
    const response = await app.request(
      signedRequest('/v1/stock/enroll', {
        session: OWNER_TOKEN,
        method: 'POST',
        body: JSON.stringify(body),
      }),
    )

    return { status: response.status, body: (await response.json()) as Record<string, string> }
  }

  return { app, enroll, records }
}

const confirmed: ConfirmEnrollment = ({ proof }) => Promise.resolve(proof === 'fictitious-passkey')
const machine = () =>
  registerMachine({ provider: 'provider-a', providerRef: 'contract-001', region: 'eu' }, NOW)
const asked = (id: string) => ({ id, reference: 'contract-001', passkey: 'fictitious-passkey' })

describe.skipIf(!mongoEnabled)('install code from the management area', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    await Promise.all([stockMachines().deleteMany({}), agentMachines().deleteMany({})])
  })

  afterAll(async () => {
    await gestaoAudit().deleteMany({ operatorId: OPERATOR })
    await closeDb()
  })

  test('the server has no verifier yet, so the operation does not exist', async () => {
    const id = await machine()

    expect((await entry('owner').enroll(asked(id))).status).toBe(404)
    expect(await agentMachines().countDocuments()).toBe(0)
  })

  test('the owner gets the code once; it enrolls the machine and is in no record', async () => {
    const id = await machine()

    await stockMachines().updateOne({ _id: id }, { $set: { verified: true } })
    const { enroll, records } = entry('owner', confirmed)
    const { status, body } = await enroll(asked(id))

    expect(status).toBe(200)
    expect(body.code).toStartWith('nbm_')
    expect(await stockMachines().findOne({ _id: id })).toMatchObject({
      generation: 2,
      verified: false,
    })
    expect(records).toMatchObject([
      { action: 'stock.enroll', outcome: 'allowed', target: { kind: 'machine', id } },
    ])
    const kept = [
      records,
      await agentMachines().find().toArray(),
      await gestaoAudit().find().toArray(),
    ]

    expect(JSON.stringify(kept)).not.toContain(body.code!)
    expect(await redeemEnrollment({ code: body.code!, publicKey: PUBLIC_KEY }, NOW)).toMatchObject({
      generation: 2,
    })
  })

  test('another role, a wrong reference or no confirmation changes nothing', async () => {
    const id = await machine()
    const owner = entry('owner', confirmed)

    expect((await entry('viewer', confirmed).enroll(asked(id))).status).toBe(403)
    for (const [body, code] of [
      [{ ...asked(id), reference: 'contract-002' }, 'reference_mismatch'],
      [{ ...asked(id), passkey: undefined }, 'confirmation_required'],
    ] as const)
      expect((await owner.enroll(body)).body).toEqual({ error: { code } } as never)
    expect(await stockMachines().findOne({ _id: id })).toMatchObject({ generation: 1 })
    expect(await agentMachines().countDocuments()).toBe(0)
  })

  test('a machine an order holds keeps its install', async () => {
    const id = await machine()

    await stockMachines().updateOne({ _id: id }, { $set: { orderId: 'order-1', verified: true } })

    expect((await entry('owner', confirmed).enroll(asked(id))).body).toEqual({
      error: { code: 'machine_held' },
    } as never)
    expect(await stockMachines().findOne({ _id: id })).toMatchObject({
      generation: 1,
      verified: true,
    })
  })
})
