import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parsePageVersions } from './contract.ts'
import {
  choices,
  mark,
  savedRevision,
  readPreviewFile,
  sha256,
  previewLink,
  previewFor,
} from './reference.ts'

const first = { version: 1, fileId: 'one', sha256: 'A', canComment: true }
const second = { version: 2, fileId: 'two', sha256: 'B', canComment: true }
const last = { ...first, version: 3, fileId: 'three' }
const ref = { ...first, title: 'Sales', teamId: 'team', botId: 'bot', artifactId: 'report' }

test('A/A/B/A keeps the first two receipts on v1 and the last on v3, never guessing by chat order', () => {
  const versions = [first, second, last]

  assert.deepEqual(
    [first, first, second, last].map((r) => savedRevision(versions, r.sha256, r)?.version),
    [1, 1, 2, 3],
  )
  assert.equal(savedRevision(versions, 'A'), null)
  assert.equal(savedRevision([second, last], 'A', first), null)
  assert.equal(savedRevision(versions, 'B', first), null)
})

test('published v1, newest v2: choose the file viewed, never carry a removed target across', () => {
  const versions = [first, second]

  assert.deepEqual(choices(ref, versions, 1), { published: 1, online: first, latest: second })
  assert.equal(choices({ ...ref, ...second }, versions, 1)?.online?.fileId, 'one')
  assert.equal(choices(ref, [second], 1), null)
  assert.equal(choices({ ...ref, ...second }, [second], 1)?.online, undefined)
  assert.equal(choices(ref, [{ ...first, fileId: 'other' }], 1), null)
})

test('the same chart caption in two places does not identify either one', () => {
  const chart = {
    selector: 'section:nth-of-type(1) > svg',
    text: 'Sales',
    rect: { x: 1, y: 2, width: 3, height: 4 },
  }
  const a = mark(ref, chart, 'Fix scale')

  assert.notEqual(a, mark(ref, { ...chart, selector: 'section:nth-of-type(2) > svg' }, 'Fix scale'))
  assert.match(a, /Drive v1 · one/)
  assert.match(a, /Fix scale/)
  assert.doesNotMatch(a, /https?:|objects|Sales/)
})

test('an old server, archived Bot or withdrawn file never offers a draft', () => {
  for (const versions of [
    [],
    [{ ...first, canComment: false }],
    [{ version: 1, sha256: 'A', fileId: 'one' }],
  ]) {
    assert.equal(choices(ref, parsePageVersions({ versions }), null), null)
  }
})

test('published v1 versus newest v2: fetch only the selected file, fail on lost access or changed bytes', async () => {
  const a = new TextEncoder().encode('A')
  const b = new TextEncoder().encode('B')
  const selected = { ...ref, sha256: await sha256(a.buffer) }
  const latest = { ...ref, ...second, sha256: await sha256(b.buffer) }
  const calls: string[][] = []
  let allowed = true
  const files = new Map([
    ['one', a],
    ['two', b],
  ])

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        mexericaBotStorageBytes: async (team: string, bot: string, file: string) => {
          calls.push([team, bot, file])
          if (!allowed) throw new Error('Forbidden')

          return files.get(file)
        },
      },
    },
  })
  try {
    assert.equal(await readPreviewFile(selected), a)
    assert.equal(await readPreviewFile(latest), b)
    files.set('one', b)
    await assert.rejects(readPreviewFile(selected), /Missing page/)
    allowed = false
    await assert.rejects(readPreviewFile(selected), /Forbidden/)
    assert.deepEqual(
      calls,
      ['one', 'two', 'one', 'one'].map((file) => ['team', 'bot', file]),
    )
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})

test('a tab keeps the original reference without a ticket and another team cannot claim it', async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] })
  const ticket = 'https://example.test/mexerica-storage/objects/temporary'

  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      api: {
        mexericaBotPageLink: async (...args: unknown[]) => {
          assert.deepEqual(args, ['team', 'bot', 'report', 1])

          return ticket
        },
      },
    },
  })
  try {
    const url = await previewLink(ref, first)
    const opened = previewFor('team', url)

    assert.deepEqual(opened, ref)
    assert.equal(previewFor('elsewhere', url), null)
    await previewLink(ref, { ...first, canComment: false })
    assert.deepEqual(previewFor('team', url), { ...ref, canComment: false })
    context.mock.timers.tick(600_001)
    assert.equal(previewFor('team', url), null)
    assert.equal(choices(opened!, [first, second], 1)?.online?.fileId, opened!.fileId)
    assert.equal(JSON.stringify(opened).includes(ticket), false)
  } finally {
    Reflect.deleteProperty(globalThis, 'window')
  }
})
