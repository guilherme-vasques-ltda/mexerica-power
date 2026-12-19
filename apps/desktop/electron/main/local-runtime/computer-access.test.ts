// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import {
  browsersAllowed,
  computerAccessAllows,
  DEFAULT_COMPUTER_PREFERENCES,
  onComputerAccessRevoked,
  OWN_COMPUTER_ACCESS,
  OWN_COMPUTER_PREFERENCES,
  parseComputerAccess,
  readComputerAccess,
  readComputerPreferences,
  seedComputerAccess,
  stopAllComputerAccess,
  withComputerAccessRequest,
  writeComputerAccess,
  writeComputerPreferences,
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
  assert.deepEqual(
    parseComputerAccess(JSON.parse(readFileSync(path.join(dir, 'computer-access.json'), 'utf8'))),
    {
      screen: false,
      apps: false,
      terminal: false,
    },
  )
})

test('revocation is synchronous, local to the device, and applies when Parar finds switches off', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))
  const other = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))
  const changes: string[] = []
  const unsubscribe = onComputerAccessRevoked(dir, (kind) => changes.push(kind))

  try {
    writeComputerAccess(dir, { terminal: true })
    writeComputerAccess(dir, { apps: true })
    stopAllComputerAccess(other)
    assert.deepEqual(changes, [])

    writeComputerAccess(dir, { apps: false })
    writeComputerAccess(dir, { apps: false })
    writeComputerAccess(dir, { screen: true })
    stopAllComputerAccess(dir)
    assert.deepEqual(changes, ['apps', 'apps', 'all'])
  } finally {
    unsubscribe()
  }
  stopAllComputerAccess(dir)
  assert.deepEqual(changes, ['apps', 'apps', 'all'])
})

test('an external writer revokes only the explicitly disabled kind, even when it was already off', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-external-'))
  const changes: string[] = []
  let observed!: (kind: string) => void
  const revoked = new Promise<string>((resolve) => {
    observed = resolve
  })
  const source = new URL('./computer-access.ts', import.meta.url).href
  const script = path.join(dir, 'external.cjs')

  writeComputerAccess(dir, { screen: false, apps: false, terminal: true })
  writeFileSync(
    script,
    `import(${JSON.stringify(source)}).then(({ writeComputerAccess }) =>
  writeComputerAccess(${JSON.stringify(dir)}, { apps: false }))`,
  )
  const unsubscribe = onComputerAccessRevoked(dir, (kind) => {
    changes.push(kind)
    observed(kind)
  })

  try {
    await promisify(execFile)(process.execPath, [script])
    assert.equal(await revoked, 'apps')
    assert.deepEqual(changes, ['apps'])
  } finally {
    unsubscribe()
    rmSync(dir, { recursive: true, force: true })
  }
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
    computerPreferences: DEFAULT_COMPUTER_PREFERENCES,
    computerPaused: false,
  })
  assert.deepEqual(seen, ['changed'])
  assert.deepEqual(await handle({ method: 'other' }), { forwarded: { method: 'other' } })
})

test("a new install of the person's own computer starts with every switch on (MEP-1241)", () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))

  assert.equal(seedComputerAccess(dir, OWN_COMPUTER_ACCESS), true)
  assert.deepEqual(readComputerAccess(dir), { screen: true, apps: true, terminal: true })
  assert.deepEqual(readComputerPreferences(dir), OWN_COMPUTER_PREFERENCES)
  // Turning one off is kept: the seed never runs over a saved choice.
  writeComputerAccess(dir, { terminal: false })
  assert.equal(seedComputerAccess(dir, OWN_COMPUTER_ACCESS), false)
  assert.deepEqual(readComputerAccess(dir), { screen: true, apps: true, terminal: false })
})

test('an existing install keeps its saved switches, and an unreadable file stays off', () => {
  const saved = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))
  const broken = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))

  writeComputerAccess(saved, { apps: true })
  assert.equal(seedComputerAccess(saved, OWN_COMPUTER_ACCESS), false)
  assert.deepEqual(readComputerAccess(saved), { screen: false, apps: true, terminal: false })
  // It keeps the stricter mode until the person changes it here, and that choice is kept.
  assert.deepEqual(readComputerPreferences(saved), DEFAULT_COMPUTER_PREFERENCES)
  writeComputerPreferences(saved, { avoidBrowsers: false })
  seedComputerAccess(saved, OWN_COMPUTER_ACCESS)
  assert.equal(readComputerPreferences(saved).avoidBrowsers, false)
  writeFileSync(path.join(broken, 'computer-access.json'), '{not json')
  assert.equal(seedComputerAccess(broken, OWN_COMPUTER_ACCESS), false)
  assert.deepEqual(readComputerAccess(broken), { screen: false, apps: false, terminal: false })
  assert.deepEqual(readComputerPreferences(broken), DEFAULT_COMPUTER_PREFERENCES)
})

test('a computer that never chose (a team Box, the CLI) keeps the old, stricter mode', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))

  assert.deepEqual(readComputerPreferences(dir), {
    avoidBrowsers: true,
    askEachApp: true,
    phoneResume: false,
  })
  writeComputerAccess(dir, { screen: true })
  assert.deepEqual(readComputerPreferences(dir), DEFAULT_COMPUTER_PREFERENCES)
})

test('the freer switches change only here, are kept by every other write, and turn back', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'computer-access-'))
  const handle = withComputerAccessRequest(undefined, dir)

  seedComputerAccess(dir, OWN_COMPUTER_ACCESS)
  assert.deepEqual(readComputerPreferences(dir), OWN_COMPUTER_PREFERENCES)
  // A request from the server (a phone, a teammate) never changes them, either way.
  const answer = (await handle({
    method: 'computerAccess',
    avoidBrowsers: true,
    askEachApp: true,
    phoneResume: false,
  })) as { computerPreferences: unknown }

  assert.deepEqual(answer.computerPreferences, OWN_COMPUTER_PREFERENCES)
  assert.deepEqual(writeComputerPreferences(dir, { avoidBrowsers: true, askEachApp: true }), {
    avoidBrowsers: true,
    askEachApp: true,
    phoneResume: true,
  })
  writeComputerAccess(dir, { screen: true })
  stopAllComputerAccess(dir)
  await handle({ method: 'computerAccess', avoidBrowsers: false, askEachApp: false })
  assert.deepEqual(readComputerPreferences(dir), {
    avoidBrowsers: true,
    askEachApp: true,
    phoneResume: true,
  })
  writeComputerPreferences(dir, { askEachApp: false, phoneResume: 'yes' })
  assert.deepEqual(readComputerPreferences(dir), {
    avoidBrowsers: true,
    askEachApp: false,
    phoneResume: true,
  })
  assert.equal(browsersAllowed(dir), false)
})
