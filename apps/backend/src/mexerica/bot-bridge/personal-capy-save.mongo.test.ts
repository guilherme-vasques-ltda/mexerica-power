import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'
import { userSessions } from '@/lib/identity/sessions'
import { pinnedFetch } from '@/lib/net/safe-outbound'

import { publicFile } from '../bot-storage/file-view'
import { createPendingFile } from '../bot-storage/files'
import { copyFile } from '../bot-storage/copy-file'
import { storageContext } from '../bot-storage/context'
import { storageFiles, storageQuotas, storageSpaces } from '../bot-storage/store'
import { trashFile, restoreFile } from '../bot-storage/trash'
import { createFolder } from '../drive/folders'

import { agentAccounts, connectAgent } from './agents'
import { capySaveFixture, CAPY_KEY, DOWNLOAD_URL, TEXT } from './personal-capy-save.fixture'

import type { CapySaveFixture } from './personal-capy-save.fixture'

process.env.MEXERICA_WEBHOOK_ENCRYPTION_KEY ??= '34'.repeat(32)

const uri = process.env.TEST_MONGODB_URI
let fx: CapySaveFixture

const stream = (parts: Uint8Array[], stall = false) =>
  new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = parts.shift()

      if (next) return controller.enqueue(next)
      if (stall) await new Promise(() => {})
      controller.close()
    },
  })

describe.skipIf(!uri)('saving a Captain’s file to Drive', () => {
  beforeAll(async () => {
    fx = await capySaveFixture(uri)
  })
  beforeEach(() => fx.reset())
  afterAll(() => fx.clean())

  const nothingKept = async (person: Awaited<ReturnType<CapySaveFixture['person']>>) => {
    expect((await person.files()).filter((file) => file.state === 'ready')).toEqual([])
    expect(
      (await person.files()).filter((file) => file.origin.kind === 'capy' && file.origin.delivery),
    ).toEqual([])
    expect(await person.usage()).toEqual({ bytes: 0, reserved: 0 })
  }

  test('is announced only with the switch on and a shared storage', async () => {
    const person = await fx.person()
    const has = async (routes = fx.bridge()) =>
      (await person.request({ kind: 'capabilities' }, routes)).text.includes('"capyFiles":1')

    expect(await has()).toBe(true)
    for (const routes of [
      fx.bridge({ capyFiles: false }),
      fx.bridge({ offProviders: ['capy'] }),
      fx.bridge({ storage: () => ({ ...fx.settings, shared: false }) }),
      fx.bridge({ storage: () => ({ ...fx.settings, enabled: false }) }),
    ]) {
      expect(await has(routes)).toBe(false)
      expect((await person.save({}, routes)).status).toBe(404)
    }
    const history = { kind: 'capy-history', ...person.target }
    const off = fx.bridge({ capyFiles: false })

    expect((await person.request({ ...history, files: true }, off)).text).toBe(
      (await person.request(history, off)).text,
    )
    await nothingKept(person)
  })

  test('history is unchanged without the flag, and with it names files and nothing else', async () => {
    const person = await fx.person()
    const history = { kind: 'capy-history', ...person.target }
    const plain = await person.request(history)

    expect(plain.body as unknown).toMatchObject({
      items: [
        { id: 'msg_user', source: 'user', text: 'Send the report' },
        { id: 'msg_report', source: 'assistant', text: 'Here it is' },
      ],
    })
    expect((plain.body as { items: object[] }).items.map(Object.keys)).toEqual([
      ['id', 'source', 'text'],
      ['id', 'source', 'text'],
    ])
    const full = await person.request({ ...history, files: true })
    const items = (full.body as { items: { files?: unknown[] }[] }).items

    expect(items).toHaveLength(3)
    expect(items[1]!.files).toEqual([
      {
        id: 'file_report',
        name: 'Report.txt',
        size: TEXT.byteLength,
        type: 'text/plain',
        version: 'v1',
      },
    ])
    expect(items[2]).toMatchObject({ text: '', files: [{ id: 'file_only', size: 3 }] })
    expect(items[2]!.files![0]).not.toHaveProperty('version')
    for (const hidden of [
      '/work/private',
      'contentSha',
      'captain-private',
      'reports/',
      'http',
      CAPY_KEY,
    ])
      expect(full.text).not.toContain(hidden)
    expect((await person.request({ ...history, files: false })).status).toBe(400)
  })

  test('keeps one copy, with its origin, for repeats, races and a lost answer', async () => {
    const person = await fx.person()

    fx.state.host = async () => {
      await Bun.sleep(100)

      return new Response(TEXT)
    }
    const answers = await Promise.all([person.save(), person.save(), person.save()])

    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200])
    expect(new Set(answers.map((answer) => answer.body.file.id)).size).toBe(1)
    expect(answers.filter((answer) => !answer.body.existing)).toHaveLength(1)
    expect(fx.state.downloads).toEqual([{ url: DOWNLOAD_URL, headers: undefined }])
    const again = await person.save()

    expect(again.body).toMatchObject({ existing: true, file: { name: 'Report.txt', folder: '' } })
    const [file, ...more] = await person.files()

    expect(more).toEqual([])
    expect(file).toMatchObject({ state: 'ready', sha256: fx.sha, size: TEXT.byteLength })
    expect(publicFile(file!)).toMatchObject({
      origin: 'capy',
      capy: {
        captainId: 'jam_fixture',
        captainName: 'Pomar',
        messageId: 'msg_report',
        version: 'v1',
      },
    })
    expect(JSON.stringify(publicFile(file!))).not.toContain('delivery')
    const space = await storageSpaces().findOne({ _id: file!.spaceId })

    expect(space).toMatchObject({ kind: 'personal', ref: person.userId })
    expect(await person.usage()).toEqual({ bytes: TEXT.byteLength, reserved: 0 })

    // A copy made by hand is just a file.
    const ctx = storageContext(fx.settings)
    const copy = await copyFile(ctx, space!, file!, '', person.userId)

    expect(copy.origin).toEqual({ kind: 'upload' })
    expect((await person.save()).body.file.id).toBe(file!._id)
  })

  test('another person or team never finds or reuses the copy', async () => {
    const owner = await fx.person()
    const mate = await fx.person(owner.teamId)
    const stranger = await fx.person()
    const first = (await owner.save()).body.file.id

    for (const other of [mate, stranger]) {
      expect(await other.files()).toEqual([])
      const saved = await other.save()

      expect(saved.body.existing).toBe(false)
      expect(saved.body.file.id).not.toBe(first)
    }
  })

  test('saves nothing when what the person confirmed has changed', async () => {
    const person = await fx.person()
    const expected = { name: 'Report.txt', size: TEXT.byteLength, version: 'v1' }

    for (const change of [
      { name: 'Other.txt' },
      { size: 1 },
      { version: 'v0' },
      { version: undefined },
    ]) {
      const refused = await person.save({ expected: { ...expected, ...change } })

      expect(refused.status).toBe(409)
      expect(refused.body.error.code).toBe('capy_file_changed')
    }
    expect(fx.state.downloads).toEqual([])
    await nothingKept(person)
  })

  test('a bad download leaves nothing behind and a retry works', async () => {
    const person = await fx.person()
    const bad: [string, () => Response][] = [
      ['short', () => new Response(stream([TEXT.slice(0, 10)]))],
      ['long', () => new Response(stream([TEXT, TEXT]))],
      ['stalled', () => new Response(stream([TEXT.slice(0, 10)], true))],
      [
        'trickle',
        () =>
          new Response(
            new ReadableStream({
              async pull(controller) {
                await Bun.sleep(200)
                controller.enqueue(TEXT.slice(0, 1))
              },
            }),
          ),
      ],
      ['redirect', () => new Response(null, { status: 302, headers: { location: DOWNLOAD_URL } })],
      ['forbidden', () => new Response('no', { status: 403 })],
      [
        'broken',
        () => {
          throw new Error(`connect failed ${DOWNLOAD_URL}`)
        },
      ],
    ]

    for (const [what, host] of bad) {
      fx.state.host = host
      const refused = await person.save()

      expect([what, refused.status, refused.body.error.code]).toEqual([
        what,
        502,
        'capy_file_incomplete',
      ])
      await nothingKept(person)
    }
    fx.state.host = () => new Response(TEXT)
    expect((await person.save()).body.existing).toBe(false)
  })

  test('refuses plain http and private addresses with the real request guard', async () => {
    const person = await fx.person()
    const real = fx.bridge({ capyDownload: { fetch: pinnedFetch } })
    let reached = 0
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: () => new Response(String(++reached)),
    })

    try {
      for (const url of [
        `http://127.0.0.1:${server.port}/x`,
        `https://127.0.0.1:${server.port}/x`,
        'https://localhost/x',
        'https://10.0.0.1/x',
        'http://example.com/x',
        'file:///etc/hostname',
      ]) {
        fx.state.url = url
        const refused = await person.save({}, real)

        expect([url, refused.body.error.code]).toEqual([url, 'capy_file_incomplete'])
      }
    } finally {
      void server.stop(true)
    }
    expect(reached).toBe(0)
    await nothingKept(person)
  })

  test('a trashed copy does not block, and restoring it does not bring back the claim', async () => {
    const person = await fx.person()
    const ctx = storageContext(fx.settings)
    const first = (await person.save()).body.file.id
    const trashed = await trashFile(ctx, (await storageFiles().findOne({ _id: first }))!)
    const second = (await person.save()).body

    expect(second.existing).toBe(false)
    expect(second.file.id).not.toBe(first)
    await restoreFile(ctx, trashed)
    expect((await person.save()).body.file.id).toBe(second.file.id)
  })

  test('an abandoned save does not block a new one', async () => {
    const person = await fx.person()
    const first = (await person.save()).body.file.id
    const done = (await storageFiles().findOne({ _id: first }))!
    const space = (await storageSpaces().findOne({ _id: done.spaceId }))!

    for (const state of ['pending', 'uploading'] as const) {
      await storageFiles().deleteMany({ spaceId: space._id })
      const dead = await createPendingFile(storageContext(fx.settings), space, {
        folder: '',
        name: done.name,
        size: done.size,
        contentType: done.contentType,
        origin: done.origin,
        createdBy: { userId: person.userId },
      })

      await storageFiles().updateOne({ _id: dead._id }, { $set: { state, updatedAt: new Date(0) } })
      const saved = await person.save()

      expect(saved.body.existing).toBe(false)
      expect(saved.body.file.id).not.toBe(dead._id)
    }
  })

  test('needs a folder that is there, in the person’s own Drive', async () => {
    const person = await fx.person()
    const gone = await person.save({ folder: 'Old reports' })

    expect([gone.status, gone.body.error.code]).toEqual([404, 'capy_folder_unavailable'])
    expect((await person.save({ folder: '../x' })).body.error.code).toBe('capy_folder_unavailable')
    expect(fx.state.downloads).toEqual([])
    await nothingKept(person)
    const first = (await person.save()).body.file
    const space = (await storageSpaces().findOne({ kind: 'personal', ref: person.userId }))!

    await storageFiles().deleteMany({ _id: first.id })
    await createFolder(space, 'Reports')
    expect((await person.save({ folder: 'Reports' })).body.file.folder).toBe('Reports')
  })

  const during: [
    string,
    (person: { teamId: string; userId: string }) => Promise<unknown> | void,
  ][] = [
    ['the connection is removed', (p) => agentAccounts().deleteMany({ userId: p.userId })],
    ['the connection is replaced', (p) => connectAgent(p, 'capy', `capy_${'n'.repeat(43)}`)],
    [
      'the Captain is archived',
      () => {
        fx.state.captain.archived = true
      },
    ],
    [
      'the file leaves the message',
      () => {
        fx.state.removed = true
      },
    ],
    [
      'the file changes',
      () => {
        fx.state.file.sha = 'other'
      },
    ],
    ['the session ends', (p) => userSessions().deleteMany({ userId: p.userId })],
    [
      'the person leaves the team',
      (p) =>
        teams().updateOne(
          { _id: new ObjectId(p.teamId), 'members.userId': new ObjectId(p.userId) },
          { $set: { 'members.$.deletedAt': new Date() } },
        ),
    ],
  ]

  for (const [what, happen] of during)
    test(`the file never appears when ${what} during the download`, async () => {
      const person = await fx.person()
      let seen: string[] = []

      fx.state.host = async () => {
        await happen(person)
        seen = (await person.files()).map((file) => file.state)

        return new Response(TEXT)
      }
      const refused = await person.save()

      expect(seen).toHaveLength(1)
      expect(refused.status).toBeGreaterThanOrEqual(400)
      expect(refused.status).toBeLessThan(500)
      expect(['capy_file_unavailable', 'bridge_session_required', 'bridge_unavailable']).toContain(
        refused.body.error.code,
      )
      expect(await person.files()).toEqual([])
      await nothingKept(person)
    })

  test('refuses what does not fit before downloading', async () => {
    const person = await fx.person()

    await storageQuotas().insertOne({
      _id: person.userId,
      limitBytes: 10,
      source: 'admin',
      updatedAt: new Date(),
    })
    const full = await person.save()

    expect([full.status, full.body.error.code]).toEqual([507, 'storage_quota_exceeded'])
    const small = fx.bridge({ storage: () => ({ ...fx.settings, maxFileBytes: 10 }) })
    const large = await person.save({}, small)

    expect([large.status, large.body.error.code]).toEqual([413, 'storage_file_too_large'])
    expect(fx.state.downloads).toEqual([])
    await nothingKept(person)
  })

  test('says so when the place the file goes to is not there', async () => {
    const person = await fx.person()
    const offline = fx.bridge({ storage: () => ({ ...fx.settings, dir: '/dev/null/files' }) })
    const refused = await person.save({}, offline)

    expect([refused.status, refused.body.error.code]).toEqual([503, 'storage_provider_unavailable'])
    await nothingKept(person)
    expect((await person.save()).body.existing).toBe(false)
  })

  test('says nothing of the address or the key, in answers or logs', async () => {
    const person = await fx.person()
    const lines: string[] = []
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args.map((arg) => Bun.inspect(arg)).join(' '))
      }),
    )
    const out = [spyOn(process.stdout, 'write'), spyOn(process.stderr, 'write')]

    try {
      for (const host of [
        () => new Response(null, { status: 403 }),
        () => {
          throw new Error(`failed ${DOWNLOAD_URL} ${CAPY_KEY}`)
        },
        () => new Response(TEXT),
      ]) {
        fx.state.host = host
        lines.push((await person.save()).text)
      }
    } finally {
      for (const spy of spies) spy.mockRestore()
    }
    lines.push(...out.flatMap((spy) => spy.mock.calls.map((call) => String(call[0]))))
    for (const spy of out) spy.mockRestore()
    const all = lines.join('\n')

    for (const secret of ['secret-signature', 'files.fixture.invalid', CAPY_KEY, 'made-up report'])
      expect(all).not.toContain(secret)
  })
})
