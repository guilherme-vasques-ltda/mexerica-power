import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { fileTransferAdmissions, fileTransferGroups, fileTransferItems } from '@/models'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId()
const scope = {
  team: team.toHexString(),
  account: 'fixture-owner',
  owner: 'fixture-owner',
  conversation: randomUUID(),
}
const selection = {
  uploadId: randomUUID(),
  length: 4,
  sha256: 'a'.repeat(64),
  fileName: 'fixture.txt',
}

test.skipIf(!enabled)(
  'the laboratory account-window quota also counts distinct parts',
  async () => {
    const { createUploadLabRoutes } = await import('./upload-lab')
    const local = { ...scope, account: 'quota-test', conversation: randomUUID() }
    let signs = 0
    const route = createUploadLabRoutes({
      authorize: async (_, id) => (id === local.conversation ? local : null),
      now: () => 50_000,
      key: Buffer.alloc(32, 8),
      adapter: {
        id: 'simulated',
        bucket: 'fixture',
        region: 'fixture',
        async sign() {
          signs++

          return { fixture: true }
        },
        async observe() {
          return { type: 'unverified' }
        },
      },
    })
    const post = (path: string, body: unknown) =>
      route.request(`/${local.conversation}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Upload-Lab-Version': '1' },
        body: JSON.stringify(body),
      })
    const parts = await Promise.all(
      Array.from({ length: 13 }, async () => {
        const uploadId = randomUUID()
        const row = (await (await post('create', { ...selection, uploadId })).json()) as object

        return { ...row, uploadId }
      }),
    )
    const issued = await Promise.all(parts.map((part) => post('ticket', part)))
    const status = await Promise.all(
      issued.map(async (result) => ((await result.json()) as { status: string }).status),
    )

    expect(status.filter((value) => value === 'reserved')).toHaveLength(12)
    expect(status.filter((value) => value === 'limited')).toHaveLength(1)
    expect(signs).toBe(12)
    await (
      await import('./upload-lab-store')
    ).eraseLabUploads({
      'scope.team': local.team,
      'scope.conversation': local.conversation,
    })
  },
)

beforeAll(async () => {
  if (enabled) await connectDb()
})

afterEach(async () => {
  if (!enabled) return
  await (await import('./upload-lab-store')).eraseLabUploads({ 'scope.team': scope.team })
  await fileTransferAdmissions().deleteMany({ _id: new RegExp(`^lab:${scope.team}:`, 'u') })
})

afterAll(async () => {
  if (!enabled) return
  await fileTransferItems().deleteMany({ teamId: team })
  await fileTransferGroups().deleteMany({ teamId: team })
  await closeDb()
})

test.skipIf(!enabled)(
  'unmounted lab route creates one group, reserves once and recovers a lost receipt using only scoped storage proof',
  async () => {
    const module = await import('./upload-lab').catch(() => null)

    expect(module).not.toBeNull()
    let now = 42_000
    let allow = true
    let proof: { type: 'absent' } | { type: 'present'; length: number; sha256: string } = {
      type: 'absent',
    }
    let signs = 0
    const parent = new Hono()

    parent.onError(errorHandler)
    parent.route(
      '/',
      module!.createUploadLabRoutes({
        async authorize(c, conversationId) {
          const account = c.req.header('fixture-account')

          if (!allow || !account || conversationId !== scope.conversation) return null

          return { ...scope, account }
        },
        now: () => now,
        key: Buffer.alloc(32, 4),
        adapter: {
          id: 'simulated',
          bucket: 'fixture',
          region: 'fixture',
          async sign(target) {
            expect(target.key).toMatch(/^transfers\//u)
            signs++

            return { destination: 'fixture-write-ticket', length: target.length }
          },
          async observe() {
            return proof
          },
        },
      }),
    )
    const post = (route: string, body: unknown, account = scope.account, version = '1') =>
      parent.request(`/${scope.conversation}/${route}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'fixture-account': account,
          'X-Upload-Lab-Version': version,
        },
        body: JSON.stringify(body),
      })
    const create = await Promise.all([post('create', selection), post('create', selection)])
    const references = (await Promise.all(create.map((result) => result.json()))) as {
      group: string
      part: string
    }[]
    const [entry] = references

    expect(references[1]).toEqual(entry)
    expect(await fileTransferGroups().countDocuments({ teamId: team })).toBe(1)
    expect(await fileTransferItems().countDocuments({ teamId: team })).toBe(1)
    expect((await post('create', selection, scope.account, 'missing')).status).toBe(404)
    expect(await fileTransferGroups().countDocuments({ teamId: team })).toBe(1)
    expect((await post('create', { ...selection, sha256: 'b'.repeat(64) })).status).toBe(409)
    const input = { uploadId: selection.uploadId, ...entry }
    const competing = await Promise.all([post('ticket', input), post('ticket', input)])
    const responses = (await Promise.all(competing.map((response) => response.json()))) as {
      status: string
      ticketUntil?: number
    }[]
    const reserved = responses.find((row) => row.status === 'reserved')

    expect(signs).toBe(1)
    expect(reserved?.ticketUntil).toBeGreaterThan(now)
    expect((await post('ticket', input, 'other-account')).status).toBe(404)
    expect((await post('ticket', { ...input, part: new ObjectId().toHexString() })).status).toBe(
      404,
    )
    expect((await post('ticket', input, scope.account, 'missing')).status).toBe(404)
    now = reserved!.ticketUntil! + 1000
    expect(await (await post('verify', input)).json()).toMatchObject({ status: 'verify_only' })
    allow = false
    proof = { type: 'present', length: 4, sha256: selection.sha256 }
    expect((await post('verify', input)).status).toBe(404)
    allow = true
    expect(await (await post('verify', input)).json()).toEqual({
      status: 'confirmed',
      group: entry!.group,
      part: entry!.part,
    })
    expect(await (await post('ticket', input)).json()).toEqual({
      status: 'confirmed',
      group: entry!.group,
      part: entry!.part,
    })
    expect(signs).toBe(1)
    expect(await fileTransferItems().findOne({ _id: new ObjectId(entry!.part) })).toMatchObject({
      status: 'ready',
      actualSize: 4,
    })
    const stored = await import('./upload-lab-store')

    expect(
      JSON.stringify(await stored.labReceipts().findOne({ group: entry!.group })),
    ).not.toContain('fixture-write-ticket')
    await stored.eraseLabUploads({ 'scope.team': new ObjectId().toHexString() })
    expect(await fileTransferGroups().countDocuments({ teamId: team })).toBe(1)
    await stored.eraseLabUploads({ 'scope.team': scope.team })
    expect(await fileTransferGroups().countDocuments({ teamId: team })).toBe(0)
    expect(await fileTransferItems().countDocuments({ teamId: team })).toBe(0)
  },
)

test.skipIf(!enabled)(
  'an expired ticket does not authorize another write until post-grace absence wins observation CAS',
  async () => {
    const { createUploadLabRoutes } = await import('./upload-lab')
    const local = { ...scope, conversation: randomUUID() }
    const uploadId = randomUUID()
    let now = 10_000
    let permitted = true
    let revokeWhileReading = false
    const both = Promise.withResolvers<void>()
    let concurrent = false
    let observations = 0
    let writes = 0
    const route = createUploadLabRoutes({
      authorize: async (_, id) => (permitted && id === local.conversation ? local : null),
      now: () => now,
      key: Buffer.alloc(32, 5),
      adapter: {
        id: 'simulated',
        bucket: 'fixture',
        region: 'fixture',
        async sign() {
          return { fakeWrite: ++writes }
        },
        async observe() {
          if (revokeWhileReading) permitted = false
          if (concurrent) {
            observations++
            if (observations === 2) both.resolve()
            await both.promise
          }

          return { type: 'absent' }
        },
      },
    })

    route.onError(errorHandler)
    const post = (path: string, body: unknown) =>
      route.request(`/${local.conversation}/${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Upload-Lab-Version': '1' },
        body: JSON.stringify(body),
      })
    const entry = (await (await post('create', { ...selection, uploadId })).json()) as {
      group: string
      part: string
    }
    const id = { ...entry, uploadId }
    const ticket = (await (await post('ticket', id)).json()) as { ticketUntil: number }

    now = ticket.ticketUntil + 119_999
    expect(await (await post('verify', id)).json()).toEqual({ status: 'verify_only' })
    expect(await (await post('ticket', id)).json()).toEqual({ status: 'verify_only' })
    now++
    revokeWhileReading = true
    expect((await post('verify', id)).status).toBe(404)
    permitted = true
    revokeWhileReading = false
    concurrent = true
    const attempts = await Promise.all([post('verify', id), post('verify', id)])
    const observed = await Promise.all(attempts.map((response) => response.json()))

    expect(
      observed.filter((response) => (response as { status: string }).status === 'pending'),
    ).toHaveLength(1)
    expect(writes).toBe(1)
    const reserved = await (await post('ticket', id)).json()

    expect(reserved).toMatchObject({ status: 'reserved' })
    expect(writes).toBe(2)
    await (
      await import('./upload-lab-store')
    ).eraseLabUploads({
      'scope.team': local.team,
      'scope.conversation': local.conversation,
    })
  },
)
