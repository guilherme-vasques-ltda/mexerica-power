// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { putWithProgress } from './upload-progress.ts'

test('streams bytes and reports progress separately from finalization', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'upload-fixture-'))
  const file = join(dir, 'fixture.txt')
  const updates: number[] = []

  try {
    writeFileSync(file, Buffer.alloc(128 * 1024))
    await putWithProgress(
      { path: file, size: 128 * 1024, contentType: 'text/plain' },
      'https://example.invalid/fixture',
      { progress: (value: number) => updates.push(value) },
      async (_, init) => {
        const request = new Request('https://example.invalid/fixture', init)

        assert.equal(request.method, 'PUT')
        assert.equal(request.headers.has('content-length'), false)
        assert.equal(request.headers.get('content-type'), 'text/plain')
        assert.equal((await request.arrayBuffer()).byteLength, 128 * 1024)

        return new Response(null, { status: 200 })
      },
    )
    assert.equal(updates.at(-1), 100)
    assert.ok(updates.some((value) => value > 0 && value < 100))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an already cancelled file never starts its PUT', async () => {
  const signal = AbortSignal.abort()

  await assert.rejects(
    putWithProgress(
      { path: 'unused', size: 42, contentType: null },
      'https://example.invalid/fixture',
      { signal },
      async () => assert.fail('cancelled upload reached transport'),
    ),
    { name: 'AbortError' },
  )
})
