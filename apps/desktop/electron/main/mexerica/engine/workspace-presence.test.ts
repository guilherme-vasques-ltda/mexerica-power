import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { test } from 'node:test'

import { needsSystem, workspacePresence } from './workspace-presence.ts'

const request = {
  owner: 'owner',
  hash: 'a'.repeat(64),
  summary: 'Edit /project/Makefile on this computer',
}
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const point = publicKey.export({ format: 'der', type: 'spki' }).subarray(-65)
const signal = new AbortController().signal

test('the host requires system approval for exceptions, and for every card with the driver', () => {
  assert.equal(
    needsSystem(
      { kind: 'command', ownerTurn: true, ownDevice: true, externalNetwork: false },
      false,
    ),
    false,
  )
  assert.equal(
    needsSystem(
      { kind: 'file', ownerTurn: true, ownDevice: true, path: 'src/note.txt', executable: false },
      false,
    ),
    false,
  )
  for (const path of [
    '../outside',
    'AGENTS.md',
    'Makefile',
    'tasks.sh',
    '.claude/rules',
    '.mcp.json',
  ])
    assert.ok(
      needsSystem(
        { kind: 'file', ownerTurn: true, ownDevice: true, path, executable: false },
        false,
      ),
    )
  assert.ok(
    needsSystem(
      { kind: 'file', ownerTurn: true, ownDevice: true, path: 'file', executable: true },
      false,
    ),
  )
  for (const kind of ['vault', 'account', 'connection'] as const)
    assert.ok(needsSystem({ kind, ownerTurn: true, ownDevice: true }, false))
  for (const change of [{ ownerTurn: false }, { ownDevice: false }, { externalNetwork: true }])
    assert.ok(
      needsSystem(
        { kind: 'command', ownerTurn: true, ownDevice: true, externalNetwork: false, ...change },
        false,
      ),
    )
  assert.ok(
    needsSystem(
      { kind: 'command', ownerTurn: true, ownDevice: true, externalNetwork: false },
      true,
    ),
  )
})

test('only a fresh signature from the pinned key for this account and effect is accepted once', async () => {
  const issued: Buffer[] = []
  const gate = workspacePresence({
    publicKey: () => point,
    sign: async (message) => {
      const signature = sign('sha256', message, privateKey)

      issued.push(signature)

      return signature
    },
    cancel: () => {},
  })
  const first = await gate.ask(request, signal)

  assert.ok(gate.consume(first, request))
  assert.equal(gate.consume(first, request), false)
  for (const change of [{ owner: 'other' }, { hash: 'b'.repeat(64) }]) {
    const proof = await gate.ask(request, signal)

    assert.equal(gate.consume(proof, { ...request, ...change }), false)
    assert.equal(gate.consume(proof, request), false)
  }
  assert.notDeepEqual(issued[0], issued[1])
})

test('a cancelled, expired or incorrect system prompt cannot fall back to a click', async () => {
  const gate = workspacePresence({
    publicKey: () => point,
    sign: async () => sign('sha256', Buffer.from('different'), privateKey),
    cancel: () => {},
  })

  await assert.rejects(gate.ask(request, AbortSignal.abort()))
  assert.equal(gate.consume(await gate.ask(request, signal), request), false)
  const unavailable = workspacePresence({
    publicKey: () => point,
    sign: () => Promise.reject(new Error('authentication rejected')),
    cancel: () => {},
  })

  await assert.rejects(unavailable.ask(request, signal))
})
