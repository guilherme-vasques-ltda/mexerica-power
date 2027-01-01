// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, test } from 'node:test'

import { createFileMoves, isMovePath, readMoveFile } from './file-moves.ts'

let home = ''
const at = (...names: string[]) => join(home, ...names)
const move = (from: string, to: string) =>
  createFileMoves((name) => at(name))({ action: 'move_file', from, to })

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), 'file-moves-'))
  for (const name of ['Desktop', 'Documents', 'Downloads', 'Private']) await mkdir(at(name))
  await writeFile(at('Desktop', 'notes.txt'), 'mine')
})
afterEach(() => rm(home, { recursive: true, force: true }))

test('renames a file and keeps its extension when the new name has none', async () => {
  assert.equal(await move('Desktop/notes.txt', 'Desktop/budget'), 'done')
  assert.deepEqual(await readdir(at('Desktop')), ['budget.txt'])
  assert.equal(await readFile(at('Desktop', 'budget.txt'), 'utf8'), 'mine')
})

test('moves into a folder that exists, or makes the one that is missing', async () => {
  await mkdir(at('Documents', 'Trips'))
  assert.equal(await move('Desktop/notes.txt', 'Documents/Trips'), 'done')
  assert.equal(await move('Documents/Trips/notes.txt', '~/Downloads/New/notes.txt'), 'done')
  assert.equal(await readFile(at('Downloads', 'New', 'notes.txt'), 'utf8'), 'mine')
})

test('moves a whole folder, never into itself', async () => {
  await mkdir(at('Desktop', 'Trip'))
  await writeFile(at('Desktop', 'Trip', 'a.txt'), 'a')
  assert.equal(await move('Desktop/Trip', 'Desktop/Trip/Inner'), 'invalid_request')
  assert.equal(await move('Desktop/Trip', 'Documents/Trip'), 'done')
  assert.equal(await readFile(at('Documents', 'Trip', 'a.txt'), 'utf8'), 'a')
})

test('never replaces what is already there', async () => {
  await writeFile(at('Documents', 'notes.txt'), 'theirs')
  assert.equal(await move('Desktop/notes.txt', 'Documents/notes.txt'), 'target_changed')
  assert.equal(await readFile(at('Documents', 'notes.txt'), 'utf8'), 'theirs')
  assert.equal(await readFile(at('Desktop', 'notes.txt'), 'utf8'), 'mine')
})

test('says when there is nothing to move', async () => {
  assert.equal(await move('Desktop/other.txt', 'Desktop/new.txt'), 'not_found')
})

test('a link does not lead out of the three folders', async () => {
  await symlink(at('Private'), at('Documents', 'Shortcut'))
  assert.equal(await move('Desktop/notes.txt', 'Documents/Shortcut/notes.txt'), 'invalid_request')
  assert.deepEqual(await readdir(at('Private')), [])
})

test('only plain names inside the three folders are a path', () => {
  for (const good of ['Desktop/a.txt', '~/Documents/x/y.pdf', 'Downloads/Relatório final.docx'])
    assert.equal(isMovePath(good), true, good)
  for (const bad of [
    'Desktop',
    'Desktop/',
    '/etc/passwd',
    'Library/a',
    'Desktop/../a',
    'Desktop/.ssh',
    'Desktop/a\\b',
    7,
  ])
    assert.equal(isMovePath(bad), false, String(bad))
  assert.equal(
    readMoveFile({ action: 'move_file', from: 'Desktop/a', to: 'Desktop/b', ends: 'send' }),
    null,
  )
})
