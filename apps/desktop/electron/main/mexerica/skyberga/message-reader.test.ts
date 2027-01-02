// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The two helpers of the Mac are scripts here: what is under test is what the app makes of them.
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { messageReader } from './message-reader.ts'

const around = {
  field: { x: 100, y: 600, width: 600, height: 28 },
  items: [],
  whole: true,
}

async function read(t: { after: (done: () => void) => void }, drawn: string, texts = ['Oi']) {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const dir = mkdtempSync(join(tmpdir(), 'message-reader-'))
  const script = (name: string, body: string) => {
    const path = join(dir, name)

    writeFileSync(path, `#!/bin/sh\n${body}\n`)
    chmodSync(path, 0o755)

    return path
  }

  t.after(() => {
    Object.defineProperty(process, 'platform', platform)
    rmSync(dir, { recursive: true })
  })
  texts.forEach((text, at) =>
    writeFileSync(join(dir, `read-${at + 1}`), JSON.stringify({ text, around })),
  )
  const executor = script(
    'executor',
    `cat >/dev/null; echo x >> ${dir}/count; n=$(wc -l < ${dir}/count | tr -d ' '); cat ${dir}/read-$n 2>/dev/null || cat ${dir}/read-${texts.length}`,
  )
  const executable = script(
    'capture',
    `[ "$1" = --asks ] && { echo true; exit 0; }; cat > ${dir}/asked; ${drawn}`,
  )
  const told: boolean[] = []
  const reader = messageReader(
    executor,
    {
      executable,
      excludedWindows: () => [7],
      protectedApps: () => [],
      unseen: (now) => void told.push(now),
    },
    async () => ({
      at: { pid: 1, startTime: '1:1', windowId: 2 },
      frame: { x: 0, y: 0, width: 1000, height: 700 },
      behind: false,
    }),
  )

  Object.defineProperty(process, 'platform', { value: 'darwin' })
  const found = await reader.readMessage(
    {} as never,
    { byCursor: true },
    new AbortController().signal,
  )

  return { found, told, reader, asked: () => readFileSync(join(dir, 'asked'), 'utf8') }
}

test('text alone is read, and a shape that only the picture shows leaves it unsure', async (t) => {
  const plain = await read(t, 'echo "[]"')

  assert.deepEqual(plain.found, { text: 'Oi', beside: { names: [], mark: '[false,[],[]]' } })
  assert.deepEqual(plain.told, [false])
  assert.match(plain.asked(), /"windowId":2.*"excludedWindows":\[7\]/u)
  const photo = await read(t, `echo '[{"x":110,"y":530,"width":64,"height":64}]'`)

  assert.equal((photo.found as { beside: { names: unknown } }).beside.names, null)
})

test('5 of 5 without Screen Recording are not sure, and the person is told why', async (t) => {
  for (let n = 0; n < 5; n++) {
    const { found, told } = await read(t, 'echo permission >&2; exit 1')

    assert.equal((found as { beside: { names: unknown } }).beside.names, null)
    assert.deepEqual(told, [true])
  }
})

test('a picture that fails for another reason is not sure, and blames no permission', async (t) => {
  const { found, told } = await read(t, 'echo frameChanged >&2; exit 1')

  assert.equal((found as { beside: { names: unknown } }).beside.names, null)
  assert.deepEqual(told, [false])
})

test('what is typed while the picture is taken is what is read', async (t) => {
  const { found } = await read(t, 'echo "[]"', ['Oi', 'Oi, Bia'])

  assert.equal((found as { text: string }).text, 'Oi, Bia')
})

test('a message that did not go is told of when macOS asks about the picture', async (t) => {
  const { told, reader } = await read(t, 'echo "[]"')

  reader.unsent()
  for (let n = 0; n < 100 && told.length < 2; n++) await new Promise((next) => setTimeout(next, 20))
  assert.deepEqual(told, [false, true])
})
