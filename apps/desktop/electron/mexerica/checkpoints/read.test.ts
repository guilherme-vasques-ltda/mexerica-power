import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import { begin, end } from './engine.ts'
import { LIMITS } from './limits.ts'
import { findTurn, latestTurn, readCopy, readTurns } from './read.ts'
import { blobPath, copyIn } from './store.ts'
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

test('a round is found by its conversation and its round key, and reading writes nothing', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const first = await round(box, 'conversation-1', 'request-1', 1000)
  const second = await round(box, 'conversation-1', 'request-2', 2000)

  await round(box, 'conversation-2', 'request-1', 3000)
  const before = snapshot(box.vault)

  assert.equal((await readTurns(box.vault)).length, 3)
  assert.equal((await findTurn(box.vault, 'conversation-1', 'request-1'))?.id, first?.id)
  assert.equal((await findTurn(box.vault, 'conversation-1', 'request-2'))?.id, second?.id)
  assert.equal(await findTurn(box.vault, 'conversation-1', 'request-9'), undefined)
  assert.equal((await latestTurn(box.vault, 'conversation-1'))?.id, second?.id)
  assert.equal(await latestTurn(box.vault, 'conversation-9'), undefined)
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
  assert.equal((await readCopy(box.vault, sha('content'))).toString(), 'content')
})

test('a copy whose content does not match its sha is refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await copyIn(box.vault, box.write('a.txt', 'content'), 100)
  writeFileSync(blobPath(box.vault, sha('content')), 'changed')
  await assert.rejects(readCopy(box.vault, sha('content')), /Damaged copy/)
})

test('a copy over 5 MB is refused before it is read', async (t) => {
  const box = sandbox()

  t.after(box.done)
  const big = Buffer.alloc(LIMITS.fileBytes + 1)
  const file = blobPath(box.vault, sha(big))

  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, big)
  await assert.rejects(readCopy(box.vault, sha(big)), /Too big/)
})

test('a missing, malformed or linked copy is refused', async (t) => {
  const box = sandbox()

  t.after(box.done)
  await assert.rejects(readCopy(box.vault, sha('nothing')), /Missing copy/)
  await assert.rejects(readCopy(box.vault, '../../etc/passwd'), /Invalid copy/)
  await assert.rejects(readCopy(box.vault, sha('x').toUpperCase()), /Invalid copy/)
  if (process.platform !== 'win32') {
    const target = box.write('../outside/x', 'x')
    const file = blobPath(box.vault, sha('x'))

    mkdirSync(path.dirname(file), { recursive: true })
    symlinkSync(target, file)
    await assert.rejects(readCopy(box.vault, sha('x')), /Missing copy|Invalid copy/)
  }
})
