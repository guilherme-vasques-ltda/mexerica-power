import assert from 'node:assert/strict'
import { mkdtemp, rm, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { PDFDocument } from 'pdf-lib'

import { encodePcm16Wav } from '../main/mexerica/skyberga/voice/wav.ts'

import { ResponsesAttachmentFiles } from './responses-attachment-files.ts'

const request = { teamId: 'team', conversationId: 'conversation', turnId: 'turn', model: 'model' }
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
  await assert.rejects(sources.inspect(owner, file, signal), { code: 'unavailable' })
  sources.allow(owner, [file], signal)
  await assert.rejects(sources.inspect({}, file, signal), { code: 'unavailable' })
  await assert.rejects(sources.inspect(owner, file, new AbortController().signal), {
    code: 'unavailable',
  })
  const matching = await sources.inspect(owner, file, signal)

  assert.equal(matching.kind, 'pdf')
  if (matching.kind !== 'pdf') assert.fail('expected PDF')
  assert.equal(matching.pageCount, 2)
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
  const { id, version } = await sources.inspect(owner, file, signal)
  const selection = {
    id,
    version,
    range: { kind: 'audio', startMs: 1000, endMs: 1500, durationMs: 2000 },
  } as const

  sources.allowTurn(owner, { ...request, selections: [selection] }, signal)
  assert.equal(await sources.resolve({ ...scope, conversation: 'other' }, selection, signal), null)
  const asset = await sources.resolve(scope, selection, signal)

  assert.ok(asset)
  const bytes = Buffer.from(await new Response(asset.open(signal)).arrayBuffer())

  assert.equal(bytes.length, 44 + 8000 * 2)
  assert.equal(bytes.readInt16LE(44), 222)
  assert.equal(bytes.readInt16LE(bytes.length - 2), 222)
  await unlink(file)
  assert.throws(asset.check)
})
