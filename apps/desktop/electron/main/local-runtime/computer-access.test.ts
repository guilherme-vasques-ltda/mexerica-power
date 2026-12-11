import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  computerAccessAllows,
  parseComputerAccess,
  readComputerAccess,
  stopAllComputerAccess,
  withComputerAccessRequest,
  writeComputerAccess,
} from './computer-access.ts'

test('standing access is off until the computer recorded otherwise', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))

  assert.deepEqual(readComputerAccess(dir), { screen: false, apps: false, terminal: false })
  assert.deepEqual(parseComputerAccess({ apps: true } as never), {
    screen: false,
    apps: true,
    terminal: false,
  })
  assert.deepEqual(parseComputerAccess('junk'), { screen: false, apps: false, terminal: false })
})

test('a partial write keeps the other switches, and stopping turns all off', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))

  assert.deepEqual(writeComputerAccess(dir, { apps: true }), {
    screen: false,
    apps: true,
    terminal: false,
  })
  assert.deepEqual(writeComputerAccess(dir, { screen: true }), {
    screen: true,
    apps: true,
    terminal: false,
  })
  assert.deepEqual(stopAllComputerAccess(dir), { screen: false, apps: false, terminal: false })
  assert.deepEqual(JSON.parse(readFileSync(path.join(dir, 'computer-access.json'), 'utf8')), {
    screen: false,
    apps: false,
    terminal: false,
  })
})

test('the human hold refuses even a switched-on kind', () => {
  const on = { screen: true, apps: true, terminal: true }

  assert.equal(computerAccessAllows(on, 'apps', false), true)
  assert.equal(computerAccessAllows(on, 'apps', true), false)
  assert.equal(computerAccessAllows({ ...on, apps: false }, 'apps', false), false)
  // A yes on the chat card lets that call through, never while a person holds the screen.
  assert.equal(computerAccessAllows({ ...on, apps: false }, 'apps', false, true), true)
  assert.equal(computerAccessAllows({ ...on, apps: false }, 'apps', true, true), false)
})

test("the card's method changes the switches and forwards anything else", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))
  const seen: unknown[] = []
  const handle = withComputerAccessRequest(
    (request) => Promise.resolve({ forwarded: request }),
    dir,
    () => seen.push('changed'),
  )

  assert.deepEqual(await handle({ method: 'computerAccess', terminal: true }), {
    computerAccess: { screen: false, apps: false, terminal: true },
  })
  assert.deepEqual(seen, ['changed'])
  assert.deepEqual(await handle({ method: 'other' }), { forwarded: { method: 'other' } })
})
