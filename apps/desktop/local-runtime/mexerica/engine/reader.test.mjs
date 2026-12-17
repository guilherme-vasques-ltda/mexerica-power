import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { before, test } from 'node:test'
import { pathToFileURL } from 'node:url'

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const cwd = path.resolve('virtual-workspace')
const operations = {
  cwd,
  read: {
    access: async (file) => {
      if (file !== path.join(cwd, 'file.txt')) throw new Error('Access denied')
    },
    readFile: async () => Buffer.from('one\ntwo\nthree'),
  },
  ls: {
    exists: (directory) => directory === cwd,
    stat: (file) => ({ isDirectory: () => file !== path.join(cwd, 'file.txt') }),
    readdir: () => ['folder', 'file.txt'],
  },
  find: {
    exists: (directory) => directory === cwd,
    glob: (pattern, dir, options) => {
      assert.equal(pattern, '*.txt')
      assert.equal(dir, cwd)
      assert.deepEqual(options, { ignore: ['**/node_modules/**', '**/.git/**'], limit: 2 })
      return [path.join(cwd, 'file.txt'), path.join(cwd, 'second.txt')]
    },
  },
}

let distribution
let inventory
let moduleUrl
before(async () => {
  const { prepareReader } = await import('./prepare-reader.mjs')
  const { readerPackage } =
    await import('../../../electron/main/mexerica/engine/reader-inventory.ts')

  inventory = readerPackage
  distribution = await mkdtemp(path.join(tmpdir(), 'mexerica-reader-test-'))
  moduleUrl = pathToFileURL(path.join(distribution, inventory.file))
  await prepareReader(distribution)
})

test.after(async () => {
  if (distribution) await rm(distribution, { recursive: true, force: true })
})

test('the opt-in reader produces only the separately pinned module and notices', async () => {
  assert.deepEqual((await readdir(distribution)).sort(), [inventory.file, inventory.notices].sort())
  const notices = await readFile(path.join(distribution, inventory.notices))

  assert.equal(sha256(await readFile(moduleUrl)), inventory.sha256)
  assert.equal(sha256(notices), inventory.noticesSha256)
  assert.match(notices.toString(), /@earendil-works\/pi-coding-agent 1\.8\.0/u)
  assert.match(notices.toString(), /typebox 1\.3\.27/u)
})

test('the official factories use only the supplied operations and keep Pi output limits', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Runtime download attempted'))
  const reader = await import(moduleUrl.href)

  assert.deepEqual(Object.keys(reader), ['createReader'])
  const offline = process.env.PI_OFFLINE

  t.after(() => {
    if (offline === undefined) delete process.env.PI_OFFLINE
    else process.env.PI_OFFLINE = offline
  })
  delete process.env.PI_OFFLINE
  assert.throws(() => reader.createReader(operations), /PI_OFFLINE=1/u)
  process.env.PI_OFFLINE = '1'
  for (const key of ['read', 'ls', 'find'])
    assert.throws(() => reader.createReader({ ...operations, [key]: undefined }), TypeError)
  assert.throws(() => reader.createReader({ ...operations, find: { exists: () => true } }), /glob/u)
  const { read, ls, find } = reader.createReader(operations)

  assert.deepEqual([read.name, ls.name, find.name], ['read', 'ls', 'find'])
  assert.deepEqual(read.parameters.required, ['path'])
  const text = await read.execute('id', { path: 'file.txt', offset: 2, limit: 1 })

  assert.equal(text.structuredContent, 'two\n\n[1 more lines in file. Use offset=3 to continue.]')
  assert.equal((await ls.execute('id', {})).content[0].text, 'file.txt\nfolder/')
  assert.equal(
    (await find.execute('id', { pattern: '*.txt', limit: 1 })).content[0].text,
    'file.txt\n\n[1 results limit reached]',
  )
  await assert.rejects(read.execute('id', { path: '../outside' }), /Access denied/u)
  await assert.rejects(read.execute('id', { path: '~/outside' }), /Home-relative/u)
  await assert.rejects(ls.execute('id', { path: '../outside' }), /Path not found/u)
  await assert.rejects(
    find.execute('id', { pattern: '*.txt', path: '../outside' }),
    /Path not found/u,
  )
  await assert.rejects(
    find.execute('id', { pattern: '*.txt' }, AbortSignal.abort()),
    /Operation aborted/u,
  )
})

test('the reader streams text and accepts inline images without local conversion', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Runtime download attempted'))
  const { createReader } = await import(moduleUrl.href)
  const offline = process.env.PI_OFFLINE

  process.env.PI_OFFLINE = '1'
  t.after(() => {
    if (offline === undefined) delete process.env.PI_OFFLINE
    else process.env.PI_OFFLINE = offline
  })

  const target = path.join(cwd, 'café.txt')
  const { read } = createReader({
    ...operations,
    read: {
      access: async (file) => assert.equal(file, target),
      readFile: async () => assert.fail('The stream should serve the read'),
      async *createReadStream(file) {
        assert.equal(file, target)
        const bytes = Buffer.from('café\nfim')

        yield bytes.subarray(0, 4)
        yield bytes.subarray(4)
      },
    },
  })

  assert.equal((await read.execute('id', { path: 'café.txt' })).structuredContent, 'café\nfim')
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=',
    'base64',
  )
  const inline = (mimeType) =>
    createReader({
      ...operations,
      read: {
        ...operations.read,
        detectImageMimeType: async () => mimeType,
        readFile: async () => png,
      },
    }).read.execute('id', { path: 'file.txt' })

  assert.deepEqual((await inline('image/png')).structuredContent, {
    type: 'image',
    data: png.toString('base64'),
    mimeType: 'image/png',
    note: 'Read image file [image/png]',
  })
  assert.match((await inline('image/bmp')).structuredContent, /unsupported inline image format/u)
})
