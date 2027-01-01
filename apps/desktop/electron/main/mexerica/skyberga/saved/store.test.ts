// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { SECRET_TEXTS } from './secrets.test.ts'
import { MAX_SAVED, savedStore } from './store.ts'

import type { SavedRequest } from '../../../../../shared/mexerica/skyberga-saved/types.ts'

/** Reversible and nothing like the text, as a vault is. */
const codec = {
  seal: (value: string) => Buffer.from(Buffer.from(value).map((byte) => byte ^ 0x5a)),
  open: (bytes: Buffer) => Buffer.from(bytes.map((byte) => byte ^ 0x5a)).toString(),
}
const request = (name: string, text = 'Bom dia'): SavedRequest => ({
  id: randomUUID(),
  name,
  steps: [{ action: 'type', role: 'AXTextArea', text }],
})
const allowed = () => {}

async function rig(context: { after: (fn: () => unknown) => void }) {
  const root = await mkdtemp(join(tmpdir(), 'saved-'))

  context.after(() => rm(root, { recursive: true, force: true }))
  const folder = join(root, 'v1')

  return {
    folder,
    store: savedStore(folder, () => codec),
    only: async () => join(folder, (await readdir(folder))[0]!),
  }
}

test('one sealed file per account, closed to others, that survives signing out', async (t) => {
  const { folder, store, only } = await rig(t)
  const mine = request('bom dia')

  assert.deepEqual(await store.read('a'), { vault: 'ready', list: [] })
  assert.equal(await store.write('a', allowed, mine.id, mine), true)
  assert.equal((await stat(await only())).mode & 0o777, 0o600)
  assert.equal((await stat(folder)).mode & 0o777, 0o700)
  assert.ok(!(await readFile(await only())).includes('Bom dia'))
  // Signing out and in again is a new run of the account over the same file.
  const later = savedStore(folder, () => codec)

  assert.deepEqual((await later.read('a')).list, [mine])
  assert.deepEqual(await later.read('b'), { vault: 'ready', list: [] })
  assert.deepEqual((await later.read('a')).list, [mine])
})

test('a file swapped, cut or of another account runs nothing and is not erased', async (t) => {
  const { store, only } = await rig(t)
  const mine = request('bom dia')

  await store.write('a', allowed, mine.id, mine)
  const path = await only()
  const whole = await readFile(path)
  const foreign = codec.seal(JSON.stringify({ account: 'b', requests: [mine] }))

  for (const bytes of [foreign, whole.subarray(0, whole.length / 2), Buffer.from('other')]) {
    await writeFile(path, bytes)
    assert.deepEqual(await store.read('a'), { vault: 'unreadable', list: [] })
    assert.equal(await store.write('a', allowed, mine.id, mine), false)
    assert.deepEqual(await readFile(path), bytes)
  }
  await store.erase('a')
  assert.deepEqual(await store.read('a'), { vault: 'ready', list: [] })
})

test('with no vault nothing is read or written', async (t) => {
  const { folder } = await rig(t)
  const store = savedStore(folder, () => null)
  const mine = request('bom dia')

  assert.deepEqual(await store.read('a'), { vault: 'none', list: [] })
  assert.equal(await store.write('a', allowed, mine.id, mine), false)
  await assert.rejects(readdir(folder))
})

test('a secret never reaches the file, even opened with the vault', async (t) => {
  const { store, only } = await rig(t)
  const ordinary = request('bom dia')

  await store.write('a', allowed, ordinary.id, ordinary)
  for (const text of SECRET_TEXTS) {
    const bad = request('ruim', text)

    assert.equal(await store.write('a', allowed, bad.id, bad), false, text)
    assert.ok(!codec.open(await readFile(await only())).includes(text), text)
  }
})

test('what this version cannot read or run stays in the file and is not listed', async (t) => {
  const { store, only } = await rig(t)
  const mine = request('bom dia')

  await store.write('a', allowed, mine.id, mine)
  const newer = { id: randomUUID(), name: 'novo', steps: [{ action: 'fly' }] }
  const sends = { id: randomUUID(), name: 'envio', steps: [{ action: 'keys', keys: 'return' }] }
  const requests = [mine, newer, sends]

  await writeFile(await only(), codec.seal(JSON.stringify({ account: 'a', requests })))
  assert.deepEqual((await store.read('a')).list, [mine])
  await store.write('a', allowed, mine.id, null)
  assert.deepEqual(JSON.parse(codec.open(await readFile(await only()))).requests, [newer, sends])
})

test('at most a hundred, and nothing once the account left', async (t) => {
  const { store } = await rig(t)

  for (let at = 0; at < MAX_SAVED; at++) {
    const one = request(`pedido ${String(at)}`)

    assert.equal(await store.write('a', allowed, one.id, one), true)
  }
  const extra = request('demais')

  assert.equal(await store.write('a', allowed, extra.id, extra), false)
  const left = () => {
    throw new Error('left')
  }

  await assert.rejects(store.write('b', left, extra.id, extra))
  assert.deepEqual((await store.read('b')).list, [])
})
