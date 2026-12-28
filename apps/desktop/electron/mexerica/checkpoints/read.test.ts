import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { begin, end } from './engine.ts'
import { LIMITS } from './limits.ts'
import { readTurns } from './read.ts'
import { blobPath, copyIn, readBlob } from './store.ts'
import { sandbox } from './test-helpers.ts'

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const plenty = { free: () => Promise.resolve(Number.MAX_SAFE_INTEGER) }

async function round(
  box: ReturnType<typeof sandbox>,
  sessionId: string,
  turnKey: string,
  at: number,
) {
  const budget = { totalUsed: 0 }
  const deps = { ...plenty, now: () => at }
  const begun = await begin(box.folder, [box.base], budget, new AbortController().signal, deps)

  box.write(`${sessionId}-${turnKey}.txt`, turnKey)

  return end(
    box.folder,
    [box.base],
    budget,
    { begun, turn: { teamId: 'team-1', sessionId, turnKey }, flags: [] },
    deps,
  )
}

function snapshot(dir: string) {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).map((entry) => {
    const file = path.join(entry.parentPath, entry.name)

    return [file, statSync(file).mtimeMs]
  })
}

test('every round of a folder is read, oldest first, and reading writes nothing', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const first = await round(box, 'conversation-1', 'request-1', 1000)
  const second = await round(box, 'conversation-1', 'request-2', 2000)

  const third = await round(box, 'conversation-2', 'request-1', 3000)
  const before = snapshot(box.vault)

  assert.deepEqual(
    (await readTurns(box.vault)).map(({ record }) => record.id),
    [first?.id, second?.id, third?.id],
  )
  assert.deepEqual(snapshot(box.vault), before)
})

test('a damaged or foreign round file is left out', async (t) => {
  const box = sandbox()

  t.after(box.done)
  mkdirSync(path.join(box.vault, 'turns'), { recursive: true })
  writeFileSync(path.join(box.vault, 'turns', 'bad.json'), '{"v":1')
  writeFileSync(path.join(box.vault, 'turns', 'old.json'), '{"v":0,"sessionId":"s","turnKey":"k"}')
  assert.deepEqual(await readTurns(box.vault), [])
  assert.deepEqual(await readTurns(path.join(box.dir, 'nothing')), [])
})

test('a copy is read by its sha, checked against it', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await copyIn(box.vault, box.write('a.txt', 'content'), 100)
  assert.equal((await readBlob(box.vault, sha('content'), LIMITS.fileBytes)).toString(), 'content')
})

test('a copy whose content does not match its sha is refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await copyIn(box.vault, box.write('a.txt', 'content'), 100)
  writeFileSync(blobPath(box.vault, sha('content')), 'changed')
  await assert.rejects(readBlob(box.vault, sha('content'), LIMITS.fileBytes), /Damaged copy/)
})

test('a copy over 5 MB is refused before it is read', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const big = Buffer.alloc(LIMITS.fileBytes + 1)
  const file = blobPath(box.vault, sha(big))

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, big)
  await assert.rejects(readBlob(box.vault, sha(big), LIMITS.fileBytes), /Too big/)
})

test('a missing, malformed or linked copy is refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await assert.rejects(readBlob(box.vault, sha('nothing'), LIMITS.fileBytes), /Missing copy/)
  await assert.rejects(readBlob(box.vault, '../../etc/passwd', LIMITS.fileBytes), /Invalid copy/)
  await assert.rejects(
    readBlob(box.vault, sha('x').toUpperCase(), LIMITS.fileBytes),
    /Invalid copy/,
  )
  if (process.platform !== 'win32') {
    const target = box.write('../outside/x', 'x')
    const file = blobPath(box.vault, sha('x'))

    mkdirSync(path.dirname(file), { recursive: true })
    symlinkSync(target, file)
    await assert.rejects(
      readBlob(box.vault, sha('x'), LIMITS.fileBytes),
      /Missing copy|Invalid copy/,
    )
  }
})
