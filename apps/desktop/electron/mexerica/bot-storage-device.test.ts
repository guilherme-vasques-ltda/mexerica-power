import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { BotStorageDeviceStream, botStorageRoot, withBotStorage } from './bot-storage-device.ts'

const KEY = 'mexerica/v1/team-1/bot/space-1/file-1'
const posix = { skip: process.platform === 'win32' }

function home() {
  return fs.realpathSync(fs.mkdtempSync(path.join(tmpdir(), 'bot-storage-device-')))
}

/** Sends the messages once the stream opens and collects what it answers until it closes. */
async function run(root: string, messages: object[]) {
  const stream = new BotStorageDeviceStream(root)
  const answers: Record<string, unknown>[] = []

  await new Promise<void>((resolve) => {
    stream.addEventListener('message', ({ data }) => {
      answers.push(JSON.parse(String(data)) as Record<string, unknown>)
    })
    stream.addEventListener('close', () => resolve())
    stream.addEventListener('open', () => {
      for (const message of messages) stream.send(JSON.stringify(message))
    })
  })

  return answers
}

const piece = (text: string) => ({ op: 'piece', data: Buffer.from(text).toString('base64') })
const write = (root: string, text: string, key = KEY, size = Buffer.byteLength(text)) =>
  run(root, [{ op: 'write', key, size }, piece(text), { op: 'end' }])

test('a file is kept under ~/.mexerica/storage/<bot>/ and read back whole', posix, async () => {
  const dir = home()
  const root = botStorageRoot(dir)

  assert.equal(root, path.join(dir, '.mexerica', 'storage'))
  assert.deepEqual(await write(root, 'hello'), [{ ok: true, size: 5 }])
  assert.equal(fs.readFileSync(path.join(root, 'space-1', 'file-1'), 'utf8'), 'hello')
  assert.equal(fs.statSync(path.join(root, 'space-1', 'file-1')).mode & 0o777, 0o600)
  assert.deepEqual(fs.readdirSync(path.join(root, 'space-1')), ['file-1'])

  const read = await run(root, [{ op: 'read', key: KEY, max: 100 }])

  assert.deepEqual(read[0], { size: 5 })
  assert.equal(Buffer.from(String(read[1]?.data), 'base64').toString(), 'hello')
  assert.deepEqual(read.at(-1), { end: true })

  assert.deepEqual(await run(root, [{ op: 'remove', key: KEY }]), [{ ok: true }])
  assert.equal(fs.existsSync(path.join(root, 'space-1')), false)
  assert.deepEqual(await run(root, [{ op: 'read', key: KEY, max: 100 }]), [{ error: 'missing' }])
  assert.deepEqual(await run(root, [{ op: 'remove', key: KEY }]), [{ error: 'missing' }])
})

test('a Drive document revision is kept the same way, in its own space folder', posix, async () => {
  const root = botStorageRoot(home())
  const key = 'mexerica/v1/team-1/document/doc-space/rev-1'

  assert.deepEqual(await write(root, '# nota', key), [{ ok: true, size: 6 }])
  assert.equal(fs.readFileSync(path.join(root, 'doc-space', 'rev-1'), 'utf8'), '# nota')
})

test('only ids become a path: no "..", absolute path or other kind of space', posix, async () => {
  const dir = home()
  const root = botStorageRoot(dir)

  for (const key of [
    'mexerica/v1/team-1/bot/../file-1',
    'mexerica/v1/team-1/bot/space-1/../../x',
    '/etc/passwd',
    path.join(dir, 'outside'),
    'mexerica/v1/team-1/group/space-1/file-1',
    'mexerica/v1/team-1/bot/space-1/file.1',
    'mexerica/v1/team-1/bot/space-1/file-1/',
  ]) {
    assert.deepEqual(await write(root, 'x', key), [])
    assert.deepEqual(await run(root, [{ op: 'remove', key }]), [])
  }
  assert.equal(fs.existsSync(path.join(dir, 'outside')), false)
  assert.equal(fs.existsSync(root), false)
})

test('a link anywhere on the way is refused, so ~/.nuphos is never reached', posix, async () => {
  const dir = home()
  const nuphos = path.join(dir, '.nuphos')
  const sentinel = path.join(nuphos, 'file-1')

  fs.mkdirSync(path.join(nuphos, 'space-1'), { recursive: true })
  fs.writeFileSync(sentinel, 'nuphos')
  fs.writeFileSync(path.join(nuphos, 'space-1', 'file-1'), 'nuphos')
  const before = fs.readdirSync(nuphos, { recursive: true })

  // The storage folder itself is a link.
  fs.mkdirSync(path.join(dir, '.mexerica'))
  fs.symlinkSync(nuphos, path.join(dir, '.mexerica', 'storage'))
  assert.deepEqual(await write(botStorageRoot(dir), 'x'), [])
  assert.deepEqual(await run(botStorageRoot(dir), [{ op: 'read', key: KEY, max: 100 }]), [])
  assert.deepEqual(await run(botStorageRoot(dir), [{ op: 'remove', key: KEY }]), [])

  // The bot's folder is a link.
  const other = home()
  const root = botStorageRoot(other)

  fs.mkdirSync(root, { recursive: true })
  fs.symlinkSync(nuphos, path.join(root, 'space-1'))
  assert.deepEqual(await write(root, 'x'), [])
  assert.deepEqual(await run(root, [{ op: 'remove', key: KEY }]), [])

  // The file is a link.
  const third = botStorageRoot(home())

  fs.mkdirSync(path.join(third, 'space-1'), { recursive: true })
  fs.symlinkSync(sentinel, path.join(third, 'space-1', 'file-1'))
  assert.deepEqual(await run(third, [{ op: 'read', key: KEY, max: 100 }]), [])
  assert.deepEqual(await run(third, [{ op: 'remove', key: KEY }]), [])

  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'nuphos')
  assert.deepEqual(fs.readdirSync(nuphos, { recursive: true }), before)
})

test('the size is held to while writing and reading', posix, async () => {
  const root = botStorageRoot(home())
  const files = () => fs.readdirSync(path.join(root, 'space-1'))

  // More bytes than announced: refused at once, nothing kept.
  assert.deepEqual(await write(root, 'toolong', KEY, 3), [])
  assert.deepEqual(files(), [])
  // Fewer bytes than announced: the end is refused, nothing kept.
  assert.deepEqual(await write(root, 'ab', KEY, 3), [])
  assert.deepEqual(files(), [])
  // A stream that stops half way keeps nothing.
  const stream = new BotStorageDeviceStream(root)

  await new Promise<void>((resolve) => {
    stream.addEventListener('close', () => resolve())
    stream.addEventListener('open', () => {
      stream.send(JSON.stringify({ op: 'write', key: KEY, size: 10 }))
      stream.send(JSON.stringify(piece('abc')))
      setTimeout(() => stream.close(), 50)
    })
  })
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(files(), [])

  // A file larger than the server takes is not read.
  assert.deepEqual(await write(root, 'abcdef'), [{ ok: true, size: 6 }])
  assert.deepEqual(await run(root, [{ op: 'read', key: KEY, max: 5 }]), [])
})

test('one request per stream, and only known ones', posix, async () => {
  const root = botStorageRoot(home())

  assert.deepEqual(await run(root, [{ op: 'list', key: KEY }]), [])
  assert.deepEqual(await run(root, [piece('x')]), [])
  assert.deepEqual(
    await run(root, [
      { op: 'write', key: KEY, size: 1 },
      { op: 'read', key: KEY, max: 10 },
    ]),
    [],
  )
  assert.deepEqual(fs.readdirSync(path.join(root, 'space-1')), [])
})

test('the computer announces that it keeps bots files', () => {
  assert.deepEqual(withBotStorage(() => ({ agents: {} }))(), {
    agents: {},
    botStorageDevice: true,
    botStorageDocuments: true,
  })
})

test('a file it may not look at is an error, never missing or removed', posix, async (t) => {
  if (process.getuid?.() === 0) return t.skip('root reads through any mode')
  const root = botStorageRoot(home())
  const space = path.join(root, 'space-1')

  await write(root, 'kept')
  fs.chmodSync(space, 0o000)
  try {
    assert.deepEqual(await run(root, [{ op: 'read', key: KEY, max: 100 }]), [])
    assert.deepEqual(await run(root, [{ op: 'remove', key: KEY }]), [])
  } finally {
    fs.chmodSync(space, 0o700)
  }
  assert.equal(fs.readFileSync(path.join(space, 'file-1'), 'utf8'), 'kept')
})
