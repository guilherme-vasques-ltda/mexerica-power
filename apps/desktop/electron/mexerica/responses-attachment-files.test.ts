import assert from 'node:assert/strict'
import { mkdtemp, open, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PDFDocument } from 'pdf-lib'

import { encodePcm16Wav } from '../main/mexerica/skyberga/voice/wav.ts'

import { ResponsesAttachmentFiles } from './responses-attachment-files.ts'

const request = {
  teamId: 'team',
  conversationId: 'conversation',
  turnId: 'turn',
  model: 'model',
  prompt: 'Review this',
}
const guard = (signal: AbortSignal) => ({ signal, check: () => signal.throwIfAborted() })
const scope = {
  account: 'account',
  team: request.teamId,
  conversation: request.conversationId,
  turn: request.turnId,
  connectionRevision: 'revision',
}

test('only a genuinely picked file for that window and account can have its pages inspected', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'media-fixture-'))
  const file = path.join(root, 'test.pdf')
  const pdf = await PDFDocument.create()
  const owner = {}
  const signal = new AbortController().signal
  const sources = new ResponsesAttachmentFiles()

  t.after(() => rm(root, { recursive: true, force: true }))
  pdf.addPage()
  pdf.addPage()
  await writeFile(file, await pdf.save())
  const handle = await open(file)
  const reads = t.mock.method(Object.getPrototypeOf(handle), 'read')

  await handle.close()

  const notPicked = [{ ok: false, issue: 'unavailable' }]
  const mustNotAsk = async () => assert.fail('unknown file asked for consent')

  assert.deepEqual(
    await sources.inspect(owner, [file], signal, guard(signal), mustNotAsk),
    notPicked,
  )
  sources.allow(owner, [file], signal)
  assert.deepEqual(await sources.inspect({}, [file], signal, guard(signal), mustNotAsk), notPicked)
  assert.deepEqual(
    await sources.inspect(owner, [file], new AbortController().signal, guard(signal), mustNotAsk),
    notPicked,
  )
  assert.equal(await sources.inspect(owner, [file], signal, guard(signal), async () => false), null)
  assert.equal(reads.mock.callCount(), 0)
  const matching = (
    await sources.inspect(owner, [file], signal, guard(signal), async (names) => {
      assert.deepEqual(names, ['test.pdf'])

      return true
    })
  )?.[0]

  assert.ok(matching?.ok)
  assert.equal(matching.kind, 'pdf')
  if (matching.kind !== 'pdf') assert.fail('expected PDF')
  assert.equal(matching.pageCount, 2)
  assert.ok(reads.mock.callCount() > 0)
  const firstPage = { kind: 'pdf', firstPage: 1, lastPage: 1, pageCount: 2 } as const

  assert.throws(
    () =>
      sources.allowTurn(
        owner,
        {
          ...request,
          selections: [{ id: matching.id, version: matching.version, range: firstPage }],
        },
        signal,
        guard(signal),
        mustNotAsk,
      ),
    { code: 'unsupported' },
  )
})

test('the resolver sends the confirmed WAV clip and rejects a source deleted before dispatch', async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), 'media-fixture-'))
  const file = path.join(root, 'test.wav')
  const owner = {}
  const signal = new AbortController().signal
  const sources = new ResponsesAttachmentFiles()
  const samples = new Int16Array(32_000)

  t.after(() => rm(root, { recursive: true, force: true }))
  samples.fill(111, 0, 16_000)
  samples.fill(222, 16_000)
  await writeFile(file, encodePcm16Wav(samples, 16_000))
  sources.allow(owner, [file], signal)
  const inspected = (
    await sources.inspect(owner, [file], signal, guard(signal), async () => true)
  )?.[0]

  assert.ok(inspected?.ok)
  const { id, version } = inspected
  const selection = {
    id,
    version,
    range: { kind: 'audio', startMs: 1000, endMs: 1500, durationMs: 2000 },
  } as const

  const staged = { ...request, selections: [selection] }
  const denied = sources.allowTurn(owner, staged, signal, guard(signal), async () => false)
  const current = { ...guard(signal), prompt: request.prompt, selections: [selection] }

  assert.equal(await denied(current), null)
  assert.equal(await denied(current), null)
  const page = new AbortController()
  const navigated = sources.allowTurn(owner, staged, signal, guard(page.signal), async () => {
    page.abort()

    return true
  })

  await assert.rejects(navigated(current), { name: 'AbortError' })
  const approve = sources.allowTurn(owner, staged, signal, guard(signal), async (prompt, files) => {
    assert.equal(prompt, request.prompt)
    assert.deepEqual(files, [{ name: 'test.wav', range: selection.range }])

    return true
  })
  const resolve = await approve(current)

  assert.ok(resolve)
  assert.equal(await resolve({ ...scope, conversation: 'other' }, selection, signal), null)
  assert.equal(
    await resolve(scope, { ...selection, range: { ...selection.range, endMs: 2000 } }, signal),
    null,
  )
  const asset = await resolve(scope, selection, signal)

  assert.ok(asset)
  const bytes = Buffer.from(await new Response(asset.open(signal)).arrayBuffer())

  assert.equal(bytes.length, 44 + 8000 * 2)
  assert.equal(bytes.readInt16LE(44), 222)
  assert.equal(bytes.readInt16LE(bytes.length - 2), 222)
  await unlink(file)
  assert.throws(asset.check)
})
