import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { messageText, offlineOutbox } from './offline-outbox.ts'

import type { KeptSend } from './offline-outbox.ts'

const scope = { userId: 'owner', hub: 'hub-a', teamId: 'team-a', sessionId: 'session-a' }
const secretText = 'fixture message to preserve'
const codec = {
  seal: (plain: string) => Buffer.from(Uint8Array.from(Buffer.from(plain), (byte) => byte ^ 0x55)),
  open: (sealed: Buffer) => Buffer.from(Uint8Array.from(sealed, (byte) => byte ^ 0x55)).toString(),
}
const send = (id: string, text = secretText): KeptSend => ({
  id,
  state: 'offline',
  createdAt: Date.now(),
  message: { id, role: 'user', parts: [{ type: 'text', text }] },
  request: { runtimeId: 'r1' },
  first: false,
  files: [{ path: '/kept/0', name: 'secret-name.pdf', size: 3, contentType: null }],
})

async function withRoot(run: (root: string) => Promise<void>) {
  const root = mkdtempSync(join(tmpdir(), 'outbox-fixture-'))

  try {
    await run(root)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('reload retains encrypted messages and files only for the original scope, in order, once each', () =>
  withRoot(async (root) => {
    const outbox = offlineOutbox(root, codec)

    await outbox.enqueue(scope, send('first'))
    await outbox.enqueue(scope, send('second'))
    await outbox.enqueue(scope, send('first'))
    const reopened = offlineOutbox(root, codec)

    for (const other of [
      { ...scope, hub: 'hub-b' },
      { ...scope, userId: 'other' },
      { ...scope, teamId: 'other' },
      { ...scope, sessionId: 'other' },
    ])
      assert.deepEqual(await reopened.list(other), [])
    for (const file of readdirSync(root)) {
      const bytes = readFileSync(join(root, file))

      assert.ok(!bytes.includes(secretText) && !bytes.includes('secret-name'))
    }
    const kept = await reopened.list(scope)

    assert.deepEqual(
      kept.map(({ id, files }) => [id, files[0]?.name]),
      [
        ['first', 'secret-name.pdf'],
        ['second', 'secret-name.pdf'],
      ],
    )
    assert.deepEqual(
      (await reopened.all(scope)).map(({ scope: found }) => found),
      [scope],
    )
    assert.deepEqual(await reopened.all({ ...scope, userId: 'other' }), [])
    await reopened.remove(scope, 'first')
    assert.equal(await reopened.update(scope, 'first', { state: 'failed' }), false)
    assert.deepEqual(await reopened.ids(), ['second'])
  }))

test('signing out erases that account and leaves the others', () =>
  withRoot(async (root) => {
    const outbox = offlineOutbox(root, codec)
    const other = { ...scope, userId: 'other' }

    await outbox.enqueue(scope, send('mine'))
    await outbox.enqueue(other, send('theirs'))
    await outbox.eraseExcept(({ userId }) => userId === 'other')
    assert.deepEqual(await outbox.list(scope), [])
    assert.equal((await outbox.list(other)).length, 1)
  }))

test('signing out erases the unreadable records too, even one it finds only then', () =>
  withRoot(async (root) => {
    const outbox = offlineOutbox(root, codec)
    const other = { ...scope, userId: 'other' }

    for (const sessionId of ['found-before', 'found-now']) {
      const before = new Set(readdirSync(root))

      await outbox.enqueue({ ...scope, sessionId }, send('damaged'))
      const name = readdirSync(root).find((file) => !before.has(file))!

      writeFileSync(join(root, name), 'fictional-damaged-record')
      if (sessionId === 'found-before') await assert.rejects(outbox.list({ ...scope, sessionId }))
    }
    await outbox.enqueue(other, send('theirs'))
    assert.equal(readdirSync(root).length, 3)
    await outbox.eraseExcept(({ userId }) => userId === 'other')
    assert.equal(readdirSync(root).length, 1)
    assert.equal((await outbox.list(other)).length, 1)
  }))

test('a conversation keeps at most twenty messages', () =>
  withRoot(async (root) => {
    const outbox = offlineOutbox(root, codec)

    for (let index = 0; index < 20; index++) await outbox.enqueue(scope, send(`m${String(index)}`))
    await assert.rejects(outbox.enqueue(scope, send('one-more')))
    assert.equal((await outbox.list(scope)).length, 20)
  }))

test('a text kept by the version before files is still there to send', () =>
  withRoot(async (root) => {
    const outbox = offlineOutbox(root, codec)

    await outbox.enqueue(scope, send('seed'))
    const file = join(root, readdirSync(root)[0]!)
    const { key } = JSON.parse(codec.open(readFileSync(file))) as { key: string }

    writeFileSync(
      file,
      codec.seal(JSON.stringify({ key, items: [{ id: 'old', text: 'before', state: 'offline' }] })),
    )
    assert.equal(messageText((await outbox.list(scope))[0]!.message), 'before')
    assert.equal((await outbox.all(scope))[0]?.items[0]?.id, 'old')
  }))

test('a damaged record is quarantined without decoding it as another account or blocking new drafts', () =>
  withRoot(async (root) => {
    const outbox = offlineOutbox(root, codec)

    await outbox.enqueue(scope, send('first'))
    const file = join(root, readdirSync(root)[0]!)
    const damaged = Buffer.from('fictional-damaged-record')

    writeFileSync(file, damaged)
    await assert.rejects(outbox.list(scope), { message: 'Offline draft recovery failed' })
    assert.deepEqual(await outbox.list(scope), [])
    const quarantined = readdirSync(root).find((name) => name.includes('.quarantine.'))

    assert.ok(quarantined)
    assert.deepEqual(readFileSync(join(root, quarantined)), damaged)
    await outbox.enqueue(scope, send('new', 'new fixture'))
    assert.equal(messageText((await outbox.list(scope))[0]!.message), 'new fixture')
  }))
