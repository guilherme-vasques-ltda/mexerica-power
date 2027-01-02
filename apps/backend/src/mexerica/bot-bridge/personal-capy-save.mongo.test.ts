import { readdir } from 'node:fs/promises'
import { createServer } from 'node:net'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { teams } from '@/lib/identity/shared'
import { userSessions } from '@/lib/identity/sessions'
import { pinnedFetch } from '@/lib/net/safe-outbound'
import { sha256Hex } from '@/mexerica/sha256-hex'

import { publicFile } from '../bot-storage/file-view'
import { createPendingFile } from '../bot-storage/files'
import { copyFile } from '../bot-storage/copy-file'
import { storageContext } from '../bot-storage/context'
import { storageFiles, storageQuotas, storageSpaces, storageUsage } from '../bot-storage/store'
import { trashFile, restoreFile } from '../bot-storage/trash'
import { createFolder, deleteFolder, renameFolder } from '../drive/folders'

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
        mark: sha256Hex('abc'),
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

  type Person = Awaited<ReturnType<CapySaveFixture['person']>>

  const refusedWith = async (answer: ReturnType<Person['save']>) => {
    const { status, body } = await answer

    return [status, body.error?.code]
  }
  const until = async (check: () => Promise<boolean>) => {
    for (let i = 0; i < 200 && !(await check()); i++) await Bun.sleep(20)
    expect(await check()).toBe(true)
  }
  const patient = () =>
    fx.bridge({
      capyDownload: { fetch: fx.download, limits: { totalMs: 30_000, idleMs: 20_000 } },
    })
  const gate = () => {
    let open!: () => void
    const wait = new Promise<void>((resolve) => {
      open = resolve
    })

    return { wait, open }
  }

  test('refuses a connection that is not the one the app was showing', async () => {
    const person = await fx.person()

    expect(await refusedWith(person.save({ revision: 'b'.repeat(64) }))).toEqual([
      404,
      'capy_file_unavailable',
    ])
    expect(fx.state.downloads).toEqual([])
    await nothingKept(person)
  })

  test('refuses a Captain of another project and a file from a person’s message', async () => {
    const person = await fx.person()

    for (const change of [{ projectId: 'project_other' }, { message: 'msg_user' }])
      expect(await refusedWith(person.save(change))).toEqual([404, 'capy_file_unavailable'])
    expect(fx.state.downloads).toEqual([])
    await nothingKept(person)
  })

  test('finds a message that moved to the second page', async () => {
    const person = await fx.person()

    fx.state.paged = true
    expect((await person.save()).body.existing).toBe(false)
  })

  test('takes one page cursor, never both', async () => {
    const person = await fx.person()
    const both = { before: 'cursor_page_two', after: 'cursor_page_two' }

    expect((await person.save(both)).status).toBe(400)
    expect((await person.request({ kind: 'capy-history', ...person.target, ...both })).status).toBe(
      400,
    )
    await nothingKept(person)
  })

  test('asks again, with the file as it is now, when only its content changed', async () => {
    const person = await fx.person()

    fx.state.version = undefined
    const expected = { name: 'Report.txt', size: TEXT.byteLength, mark: sha256Hex('abc') }

    fx.state.file.sha = 'other'
    for (const seen of [expected, { ...expected, mark: undefined }]) {
      const refused = await person.save({ expected: seen })

      expect(refused.status).toBe(409)
      expect(refused.body.error as unknown).toMatchObject({
        code: 'capy_file_changed',
        details: {
          file: {
            id: 'file_report',
            name: 'Report.txt',
            size: TEXT.byteLength,
            mark: sha256Hex('other'),
          },
        },
      })
      expect(refused.text).not.toContain('contentSha')
      expect(Object.keys((refused.body.error as unknown as { details: object }).details)).toEqual([
        'file',
      ])
    }
    expect(fx.state.downloads).toEqual([])
    await nothingKept(person)
    expect((await person.save()).body.existing).toBe(false)
  })

  test('drops invisible and direction-changing characters from names', async () => {
    const person = await fx.person()

    fx.state.file.name = 'Report\u202Efdp\u200B\u2066.txt'
    const shown = await person.request({ kind: 'capy-history', ...person.target, files: true })

    expect(shown.text).toContain('"name":"Reportfdp.txt"')
    const saved = await person.save({
      expected: {
        name: 'Reportfdp.txt',
        size: TEXT.byteLength,
        version: 'v1',
        mark: sha256Hex('abc'),
      },
    })

    expect(saved.body.file.name).toBe('Reportfdp.txt')
  })

  test('never reaches a private address, even where the operator allows them', async () => {
    const person = await fx.person()
    const real = fx.bridge({ capyDownload: { fetch: pinnedFetch } })
    const { outbound } = config.byos
    const allowed = outbound.allowPrivateHosts
    let connections = 0
    const server = createServer((socket) => {
      connections++
      socket.destroy()
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as { port: number }

    outbound.allowPrivateHosts = true
    try {
      for (const url of [`https://127.0.0.1:${port}/x`, `https://localhost:${port}/x`]) {
        fx.state.url = url
        expect(await refusedWith(person.save({}, real))).toEqual([502, 'capy_file_incomplete'])
      }
    } finally {
      outbound.allowPrivateHosts = allowed
      server.close()
    }
    expect(connections).toBe(0)
    await nothingKept(person)
  })

  const access = async (person: Person) => {
    const space = (await storageSpaces().findOne({ kind: 'personal', ref: person.userId }))!

    return { space, userId: person.userId, folder: (path: string) => path }
  }

  const inFolder = async () => {
    const person = await fx.person()
    const first = (await person.save()).body.file.id

    await storageFiles().deleteMany({ _id: first })
    await storageUsage().deleteMany({ _id: person.userId })
    const { space } = await access(person)

    await createFolder(space, 'Reports')

    return person
  }

  test('a folder deleted during the download does not come back', async () => {
    const person = await inFolder()

    fx.state.host = async () => {
      await deleteFolder(storageContext(fx.settings), (await access(person)) as never, 'Reports')

      return new Response(TEXT)
    }
    expect(await refusedWith(person.save({ folder: 'Reports' }))).toEqual([
      404,
      'capy_folder_unavailable',
    ])
    expect(await person.files()).toEqual([])
    expect((await access(person)).space.folders ?? []).not.toContain('Reports')
    await nothingKept(person)
  })

  test('a folder renamed during the download takes the copy with it', async () => {
    const person = await inFolder()

    fx.state.host = async () => {
      await renameFolder((await access(person)) as never, 'Reports', 'Sales')

      return new Response(TEXT)
    }
    expect((await person.save({ folder: 'Reports' })).body.file.folder).toBe('Sales')
  })

  test('a copy restored while it was being read keeps being the copy', async () => {
    const person = await fx.person()
    const first = (await person.save()).body.file.id
    const real = Reflect.get(Collection.prototype, 'findOne') as (
      ...args: unknown[]
    ) => Promise<unknown>
    let stale = true
    const spy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
      this: Collection,
      ...args: unknown[]
    ) {
      const found = await real.apply(this, args)

      if (!stale || !found || !('origin.delivery' in (args[0] as object))) return found as never
      stale = false

      return { ...(found as object), trashedAt: new Date() } as never
    } as never)

    try {
      expect((await person.save()).body).toMatchObject({ existing: true, file: { id: first } })
    } finally {
      spy.mockRestore()
    }
    expect(stale).toBe(false)
    expect(await person.files()).toHaveLength(1)
  })

  test('tells a waiting request nothing once its connection is gone', async () => {
    const person = await fx.person()
    const first = (await person.save()).body.file.id
    const claim = (state: 'uploading' | 'ready') =>
      storageFiles().updateOne({ _id: first }, { $set: { state, updatedAt: new Date() } })

    await claim('uploading')
    const waiting = person.save()

    await Bun.sleep(600)
    await agentAccounts().deleteMany({ userId: person.userId })
    await claim('ready')
    expect(await refusedWith(waiting)).toEqual([404, 'capy_file_unavailable'])
  })

  test('a running save keeps saying it is alive', async () => {
    const person = await fx.person()
    const held = gate()

    fx.state.host = async () => {
      await held.wait

      return new Response(TEXT)
    }
    const saving = person.save({}, patient())

    await until(async () => (await person.files()).length === 1)
    const [before] = await person.files()

    await Bun.sleep(3400)
    const [after] = await person.files()

    held.open()
    expect(after!.updatedAt.getTime()).toBeGreaterThan(before!.updatedAt.getTime())
    expect((await saving).body.existing).toBe(false)
  }, 15_000)

  for (const when of ['before the bytes start', 'in the middle of the bytes'] as const)
    test(`a live save taken over ${when} publishes nothing and keeps no room`, async () => {
      const person = await fx.person()
      const held = gate()

      fx.state.host = async () => {
        if (when === 'before the bytes start') {
          await held.wait

          return new Response(TEXT)
        }
        let part = 0

        return new Response(
          new ReadableStream<Uint8Array>({
            async pull(controller) {
              if (part === 0) controller.enqueue(TEXT.slice(0, 10))
              else {
                await held.wait
                controller.enqueue(TEXT.slice(10))
                controller.close()
              }
              part++
            },
          }),
        )
      }
      const slow = person.save({}, patient())
      const state = when === 'before the bytes start' ? 'pending' : 'uploading'

      await until(async () => (await person.files())[0]?.state === state)
      const [silent] = await person.files()

      await storageFiles().updateOne({ _id: silent!._id }, { $set: { updatedAt: new Date(0) } })
      fx.state.host = () => new Response(TEXT)
      const taken = await person.save()

      held.open()
      expect(taken.body.existing).toBe(false)
      expect(await refusedWith(slow)).toEqual([502, 'capy_file_incomplete'])
      expect((await person.files()).map((file) => [file._id, file.state])).toEqual([
        [taken.body.file.id, 'ready'],
      ])
      expect(await person.usage()).toEqual({ bytes: TEXT.byteLength, reserved: 0 })
    })

  test('a save the clean-up claimed first asks to try again', async () => {
    const person = await fx.person()

    fx.state.host = async () => {
      await storageFiles().updateMany({ teamId: person.teamId }, { $set: { state: 'discarding' } })

      return new Response(TEXT)
    }
    expect(await refusedWith(person.save())).toEqual([502, 'capy_file_incomplete'])
    expect(await person.files()).toEqual([])
    await nothingKept(person)
  })

  test('a save taken over once its bytes are in publishes nothing and keeps no room', async () => {
    const person = await fx.person()
    let taken: Awaited<ReturnType<Person['save']>> | undefined

    fx.state.onMessages = async () => {
      const [written] = await person.files()

      // The read between the last byte and the file showing.
      if (written?.state !== 'uploading') return
      fx.state.onMessages = async () => {}
      await storageFiles().updateOne({ _id: written._id }, { $set: { updatedAt: new Date(0) } })
      taken = await person.save()
    }
    expect(await refusedWith(person.save())).toEqual([502, 'capy_file_incomplete'])
    expect(taken!.body.existing).toBe(false)
    expect((await person.files()).map((file) => [file._id, file.state])).toEqual([
      [taken!.body.file.id, 'ready'],
    ])
    expect(await person.usage()).toEqual({ bytes: TEXT.byteLength, reserved: 0 })
  })

  test('a save never says why the origin cannot be read, though the conversation does', async () => {
    const person = await fx.person()
    const history = { kind: 'capy-history', ...person.target }

    for (const [status, reason] of [
      [404, 'captain_gone'],
      [401, 'key_refused'],
      [403, 'no_access'],
    ] as const) {
      fx.state.captainStatus = status
      expect((await person.request(history)).text).toContain(reason)
      const refused = await person.save()

      expect(await refusedWith(Promise.resolve(refused))).toEqual([404, 'capy_file_unavailable'])
      expect(refused.body.error).not.toHaveProperty('details')
    }
    await nothingKept(person)
  })

  const fences = async () =>
    (await readdir(fx.settings.dir, { recursive: true })).filter(
      (path) => path.endsWith('fence') || path.endsWith('.partial'),
    )

  test('a save refused once its bytes are in leaves no fence on the disk', async () => {
    const person = await fx.person()
    const before = await fences()

    fx.state.host = () => {
      fx.state.file.sha = 'other'

      return new Response(TEXT)
    }
    expect(await refusedWith(person.save())).toEqual([404, 'capy_file_unavailable'])
    expect(await fences()).toEqual(before)
    await nothingKept(person)
  })

  test('a claim that cannot be read neither hides the refusal nor keeps the room', async () => {
    const person = await fx.person()
    const real = Reflect.get(Collection.prototype, 'findOne') as (
      ...args: unknown[]
    ) => Promise<unknown>
    let failed = 0
    const spy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
      this: Collection,
      ...args: unknown[]
    ) {
      const filter = args[0] as { _id?: unknown; 'origin.delivery'?: unknown } | undefined

      if (filter?._id && filter['origin.delivery']) {
        failed++
        throw new Error('database away')
      }

      return (await real.apply(this, args)) as never
    } as never)

    fx.state.host = () => new Response(null, { status: 403 })
    try {
      expect(await refusedWith(person.save())).toEqual([502, 'capy_file_incomplete'])
    } finally {
      spy.mockRestore()
    }
    expect(failed).toBe(1)
    expect(await person.files()).toEqual([])
    await nothingKept(person)
  })
})
