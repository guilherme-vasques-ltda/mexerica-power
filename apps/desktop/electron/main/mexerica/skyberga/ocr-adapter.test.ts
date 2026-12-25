// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { createOcrAdapter } from './ocr-adapter.ts'

function fakeSpawn(payload: { stdout?: string; stderr?: string; code?: number }) {
  const stdinChunks: string[] = []
  const launch = (() => {
    const child = new EventEmitter() as EventEmitter & {
      stdin: PassThrough
      stdout: PassThrough
      stderr: PassThrough
      kill: () => boolean
    }

    child.stdin = new PassThrough()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.kill = () => true
    child.stdin.on('data', (chunk: Buffer) => stdinChunks.push(chunk.toString('utf8')))
    child.stdin.on('end', () => {
      if (payload.stdout) child.stdout.write(payload.stdout)
      if (payload.stderr) child.stderr.write(payload.stderr)
      child.stdout.end()
      child.stderr.end()
      child.emit('close', payload.code ?? 0)
    })

    return child
  }) as unknown as NonNullable<Parameters<typeof createOcrAdapter>[0]['launch']>

  return { launch, stdinChunks }
}

const surface = { windowId: 77, appPid: 1234, identity: 'win-77', startTime: '1700000:12' }

test('returns quick_unsupported on non-macOS platforms without spawning helper', async () => {
  let spawned = false
  const ocr = createOcrAdapter({
    platform: 'win32',
    executable: '/opt/skyberga-ocr',
    surface: () => surface,
    excludedWindows: () => [],
    launch: (() => {
      spawned = true
      throw new Error('should not spawn')
    }) as never,
  })
  const res = await ocr(surface, new AbortController().signal, () => true)

  assert.deepEqual(res, { ok: false, error: 'quick_unsupported' })
  assert.equal(spawned, false)
})

test('parses valid macOS OCR helper output and passes exclusions/protectedApps', async () => {
  const fake = fakeSpawn({
    stdout:
      JSON.stringify({
        ok: true,
        windowId: 77,
        count: 1,
        labels: [
          {
            text: 'Salvar',
            rect: { x: 10, y: 20, width: 60, height: 24 },
            windowId: 77,
            confidence: 0.99,
          },
        ],
      }) + '\n',
  })
  const ocr = createOcrAdapter({
    platform: 'darwin',
    executable: '/opt/skyberga-ocr',
    surface: () => surface,
    excludedWindows: () => [901, 902],
    protectedApps: () => ['com.1password.1password'],
    launch: fake.launch,
  })
  const res = await ocr(surface, new AbortController().signal, () => true)

  assert.equal(res.ok, true)
  if (res.ok) {
    assert.equal(res.labels.length, 1)
    assert.equal(res.labels[0]?.text, 'Salvar')
  }
  const sent = JSON.parse(fake.stdinChunks.join('')) as {
    windowId: number
    excludedWindows: number[]
    protectedApps: string[]
    maxLabels: number
  }

  assert.equal(sent.windowId, 77)
  assert.deepEqual(sent.excludedWindows, [901, 902])
  assert.deepEqual(sent.protectedApps, ['com.1password.1password'])
  assert.equal(sent.maxLabels, 200)
})

test('the finer reading is asked for by name and gets more time', async () => {
  for (const accurate of [false, true]) {
    const fake = fakeSpawn({
      stdout: JSON.stringify({ ok: true, windowId: 77, labels: [] }) + '\n',
    })
    const ocr = createOcrAdapter({
      platform: 'darwin',
      executable: '/opt/skyberga-ocr',
      surface: () => surface,
      excludedWindows: () => [],
      timeoutMs: 1000,
      launch: fake.launch,
    })

    assert.equal((await ocr(surface, new AbortController().signal, () => true, accurate)).ok, true)
    const sent = JSON.parse(fake.stdinChunks.join('')) as { accurate?: boolean; timeoutMs: number }

    assert.equal(sent.accurate, accurate || undefined)
    assert.equal(sent.timeoutMs, accurate ? 2500 : 1000)
  }
})

test('maps protected overlap/secureInput to quick_protected_app and rejects malformed JSON', async () => {
  const overlap = fakeSpawn({ stderr: 'overlap\n', code: 1 })
  const ocrOverlap = createOcrAdapter({
    platform: 'darwin',
    executable: '/opt/skyberga-ocr',
    surface: () => surface,
    excludedWindows: () => [],
    launch: overlap.launch,
  })

  assert.deepEqual(await ocrOverlap(surface, new AbortController().signal, () => true), {
    ok: false,
    error: 'quick_protected_app',
  })

  const badLabels = fakeSpawn({
    stdout: JSON.stringify({
      ok: true,
      windowId: 77,
      labels: [{ text: '', rect: { x: 0, y: 0, width: -5, height: 1 } }],
    }),
  })
  const ocrBad = createOcrAdapter({
    platform: 'darwin',
    executable: '/opt/skyberga-ocr',
    surface: () => surface,
    excludedWindows: () => [],
    launch: badLabels.launch,
  })

  assert.deepEqual(await ocrBad(surface, new AbortController().signal, () => true), {
    ok: false,
    error: 'quick_unsupported',
  })
})
