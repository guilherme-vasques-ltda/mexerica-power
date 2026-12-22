import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { test } from 'node:test'

import { videoArchive } from './archive.ts'

const scope = { hub: 'fixture', account: 'person', team: 'team', conversation: 'conversation' }
const bytes = Buffer.from('synthetic recording')
const clip = {
  name: 'Gravação de exemplo.webm',
  mime: 'video/webm',
  durationMs: 3000,
  bytes,
} as const
const check = () => {}

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'selected-video-'))
  const data = new Map<string, string>()
  const cipher = {
    seal(value: string) {
      const key = `fake-sealed-${data.size}`

      data.set(key, value)

      return Buffer.from(key)
    },
    open(value: Buffer) {
      return data.get(value.toString()) ?? ''
    },
  }

  return { dir, cipher, clean: () => rm(dir, { recursive: true, force: true }) }
}

test('a persisted clip has an opaque reference and is only readable in its original scope', async (t) => {
  const fixture = await setup()

  t.after(fixture.clean)
  const store = videoArchive(fixture.dir, () => fixture.cipher)
  const id = await store.save(scope, clip, check)
  const saved = await readdir(fixture.dir, { recursive: true })
  const sealed = saved.find((item) => basename(item) === `${id}.sealed`)

  assert.ok(sealed)
  assert.match((await readFile(join(fixture.dir, sealed))).toString(), /^fake-sealed-/u)
  const reopened = videoArchive(fixture.dir, () => fixture.cipher)

  assert.deepEqual(await reopened.list(scope, check), [id])
  await assert.rejects(store.save(scope, { ...clip, bytes: Buffer.from('duplicate') }, check, id))
  assert.deepEqual(await reopened.read(scope, id, check), clip)
  for (const field of ['hub', 'account', 'team', 'conversation'] as const)
    assert.equal(await reopened.read({ ...scope, [field]: 'elsewhere' }, id, check), null)
  assert.equal(await reopened.read(scope, '../clip', check), null)
})

test('removing an attachment or its conversation does not erase originals in another conversation', async (t) => {
  const fixture = await setup()

  t.after(fixture.clean)
  const store = videoArchive(fixture.dir, () => fixture.cipher)
  const other = { ...scope, conversation: 'other' }
  const a = await store.save(scope, clip, check)
  const b = await store.save(scope, clip, check)
  const c = await store.save(other, clip, check)

  await store.remove(scope, a, check)
  assert.equal(await store.read(scope, a, check), null)
  assert.deepEqual(await store.read(scope, b, check), clip)
  await store.removeConversation(scope, check)
  assert.deepEqual(await store.list(scope, check), [])
  await assert.rejects(store.save(scope, clip, check), { code: 'unavailable' })
  assert.equal(await store.read(scope, b, check), null)
  assert.deepEqual(await store.read(other, c, check), clip)
})

test('missing secure storage and an expired account do not store a recording', async (t) => {
  const fixture = await setup()

  t.after(fixture.clean)
  const noCipher = videoArchive(fixture.dir, () => null)
  const store = videoArchive(fixture.dir, () => fixture.cipher)
  const stopped = () => {
    throw new Error('stopped')
  }

  await assert.rejects(noCipher.save(scope, clip, check), { code: 'unavailable' })
  await assert.rejects(store.save(scope, clip, stopped), /stopped/u)
  assert.deepEqual(await readdir(fixture.dir), [])
})
