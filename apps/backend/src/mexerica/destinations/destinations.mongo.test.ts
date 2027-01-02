// Enter the routes/agent module graph through its barrel first, as chat-preview-context.test.ts does.
import '@/routes/agent'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'

import { addressesRead } from './addresses'
import { approvalKey, assertDestinations } from './guard'
import {
  allowDestinations,
  destinations,
  eraseAccountDestinations,
  readOutside,
  readOutsideEvidence,
  refuseDestinations,
  rememberRead,
} from './store'

const user = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const AGENT = 'agent'
const EVE = 'eve@evil.test'
const inText = { address: EVE, names: [], field: false }

describe.skipIf(!process.env.TEST_MONGODB_URI)('addresses read outside, with MongoDB', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await eraseAccountDestinations(user)
    await eraseAccountDestinations(other)
    await agentConversations().deleteMany({ userId: user })
    await agentMessages().deleteMany({ userId: user })
    await closeDb()
  })

  test('each person has their own, with no address stored', async () => {
    await rememberRead(user, [inText], 'mail', false)
    await rememberRead(user, [{ address: EVE, names: ['Eve $x'], field: true }], 'page', false)
    const [row] = await readOutside(user, [EVE, 'ana@acme.test'])

    expect(row).toMatchObject({ address: EVE, from: 'mail', names: ['Eve $x'], field: true })
    expect(row?.expiresAt).toBeInstanceOf(Date)
    expect(await readOutside(other, [EVE])).toEqual([])
    expect(JSON.stringify(await destinations().find({ userId: user }).toArray())).not.toContain(EVE)
  })

  test('a no is kept with its turn; a yes stays, also when the address is read again', async () => {
    await refuseDestinations(user, [EVE], 'turn')
    expect((await readOutside(user, [EVE]))[0]?.refusedIn).toBe('turn')
    await allowDestinations(user, AGENT, [EVE])
    await rememberRead(user, [inText], 'mail', false)
    expect((await readOutside(user, [EVE]))[0]?.allowedFor).toEqual([AGENT])
    expect((await destinations().findOne({ userId: user }))?.expiresAt).toBeUndefined()
  })

  test('an ambiguous address can require review but cannot establish its origin', async () => {
    const address = 'person@example.test'
    const full = `record=${address}`
    const first = new Date('2099-01-01T12:00:00Z')
    const next = new Date('2099-01-02T12:00:00Z')

    await rememberRead(user, addressesRead(`Address ${full}`, true), 'page', false, first)
    expect(await readOutside(user, [address])).toMatchObject([{ address }])
    expect(await readOutsideEvidence(user, [address])).toEqual([])
    expect(await readOutsideEvidence(user, [full])).toMatchObject([{ from: 'page' }])
    await rememberRead(user, addressesRead(`Address ${address}`, true), 'mail', false, first)
    const evidence = await readOutsideEvidence(user, [address])

    expect(evidence).toMatchObject([{ from: 'mail' }])
    await rememberRead(user, addressesRead(`Address ${full}`, true), 'page', false, next)
    expect(await readOutsideEvidence(user, [address])).toEqual(evidence)
    expect(await readOutsideEvidence(other, [address, full])).toEqual([])
  })

  test('the server refuses the call until the person writes the address or approves it', async () => {
    const sessionId = `destinations-${crypto.randomUUID()}`
    const teamId = new ObjectId().toHexString()
    const says = (index: number, text: string, metadata?: object) =>
      agentMessages().insertOne({
        sessionId,
        userId: user,
        messageId: `${sessionId}-${String(index)}`,
        index,
        role: 'user',
        parts: [{ type: 'text', text }],
        ...(metadata ? { metadata } : {}),
        createdAt: new Date(),
        updatedAt: new Date(),
      } as never)
    const send = (address: string, tool = 'GMAIL_SEND_EMAIL') =>
      assertDestinations({ sid: sessionId, own: user, tid: teamId }, tool, {
        recipient_email: address,
      }).then(
        () => 'sent',
        (error: unknown) => (error as { code?: string }).code,
      )
    const [zoe, gil] = ['zoe@evil.test', 'gil@evil.test']

    await agentConversations().insertOne({
      sessionId,
      userId: user,
      teamId,
      title: 'Test',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await says(0, 'Resume meus e-mails')
    for (const address of [zoe, gil])
      await rememberRead(user, [{ address, names: [], field: false }], 'mail', false)
    expect(await send(zoe)).toBe('sent')
    await setSessionBypass(sessionId, user, true)
    expect(await send(zoe)).toBe('destination_needs_approval')
    await says(1, `Manda para ${zoe}`, { sender: { type: 'agent', id: 'bot' } })
    expect(await send(zoe)).toBe('destination_needs_approval')
    await says(2, `Pode mandar para ${zoe}`, { sender: { type: 'user', id: user } })
    expect(await send(zoe)).toBe('sent')
    expect(await send(gil)).toBe('destination_needs_approval')
    await allowDestinations(user, 'another-agent', [gil])
    expect(await send(gil)).toBe('destination_needs_approval')
    await allowDestinations(user, sessionId, [gil])
    expect(await send(gil)).toBe('sent')
    expect(await send(gil, 'WALLET_SEND_PAYMENT')).toBe('destination_needs_approval')
    await allowDestinations(user, approvalKey(sessionId, 'pay'), [gil])
    expect(await send(gil, 'WALLET_SEND_PAYMENT')).toBe('sent')
    expect(await send(gil, 'GOOGLEDRIVE_TRANSFER_OWNERSHIP')).toBe('destination_needs_approval')
    await allowDestinations(user, approvalKey(sessionId, 'share'), [gil])
    expect(await send(gil, 'GOOGLEDRIVE_CREATE_PERMISSION')).toBe('sent')
    expect(await send(gil, 'GOOGLEDRIVE_TRANSFER_OWNERSHIP')).toBe('destination_needs_approval')
    await allowDestinations(user, approvalKey(sessionId, 'owner'), [gil])
    expect(await send(gil, 'GOOGLEDRIVE_TRANSFER_OWNERSHIP')).toBe('sent')
    expect(await send(gil, 'GMAIL_CREATE_FILTER')).toBe('destination_needs_approval')
    await allowDestinations(user, approvalKey(sessionId, 'forward'), [gil])
    expect(await send(gil, 'GMAIL_CREATE_FILTER')).toBe('sent')
    expect(await send(gil, 'GMAIL_ADD_DELEGATE')).toBe('destination_needs_approval')
    await allowDestinations(user, approvalKey(sessionId, 'mailbox'), [gil])
    expect(await send(gil, 'GMAIL_ADD_DELEGATE')).toBe('sent')
    expect(await send(gil, 'GOOGLECALENDAR_ACL_INSERT')).toBe('destination_needs_approval')
  })

  test('nothing is left once the account is erased', async () => {
    await eraseAccountDestinations(user)
    expect(await destinations().countDocuments({ userId: user })).toBe(0)
  })
})
