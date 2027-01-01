// "Always allow" on OpenCode 2.x lasts until it closes, and never reaches OpenCode's own list.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { openCodeAlways } from '../image/mexerica/opencode-always.mjs'

const options = [
  { optionId: 'once', kind: 'allow_once' },
  { optionId: 'always', kind: 'allow_always' },
  { optionId: 'reject', kind: 'reject_once' },
]
const edit = (path) => ({ name: 'write', kind: 'edit', locations: [{ path }] })
const shell = (command) => ({ name: 'shell', kind: 'execute', rawInput: { command } })
let id = 0
const ask = (always, toolCall, directory = '/w') =>
  always.answer({ id: ++id, params: { toolCall, options } }, directory)?.result.outcome.optionId
const reply = (always, optionId) =>
  always.answered({ id, result: { outcome: { outcome: 'selected', optionId } } }).result.outcome
    .optionId

test('an always goes to OpenCode as once and covers the next edits of that folder', () => {
  const always = openCodeAlways()

  assert.equal(ask(always, edit('/w/a')), undefined)
  assert.equal(reply(always, 'always'), 'once')
  assert.equal(ask(always, { ...edit('/w/sub/b'), name: 'edit' }), 'once')
  assert.equal(ask(always, edit('/w/a'), '/other'), undefined)
  always.stop()
  assert.equal(ask(always, edit('/w/a')), undefined)
})

test('a path outside the folder is asked about every time', () => {
  const always = openCodeAlways()

  for (const path of ['/x/a', '/w/../x/a', '/w2/a', undefined]) {
    ask(always, edit('/w/a'))
    reply(always, 'always')
    assert.equal(ask(always, edit(path)), undefined)
    assert.equal(reply(always, 'always'), 'once')
    assert.equal(ask(always, edit(path)), undefined)
  }
})

test('a command covers only itself, and another tool only its own name', () => {
  const always = openCodeAlways()

  ask(always, shell('ls'))
  reply(always, 'always')
  assert.equal(ask(always, shell('ls')), 'once')
  assert.equal(ask(always, shell('ls; rm -r x')), undefined)
  ask(always, { name: 'team_read', kind: 'other' })
  reply(always, 'always')
  assert.equal(ask(always, { name: 'team_read', kind: 'other' }), 'once')
  assert.equal(ask(always, { name: 'team_delete', kind: 'other' }), undefined)
  assert.equal(ask(always, { kind: 'other' }), undefined)
})

test('a command is asked about again when it runs in another place', () => {
  const always = openCodeAlways()
  const at = (path) => ({ ...shell('rm -rf dist'), locations: [{ path }] })

  ask(always, at('/w'))
  reply(always, 'always')
  assert.equal(ask(always, at('/w')), 'once')
  assert.equal(ask(always, at('/w/sub')), undefined)
})

test('once and reject pass through and are not remembered', () => {
  const always = openCodeAlways()

  for (const answer of ['once', 'reject']) {
    assert.equal(ask(always, edit('/w/a')), undefined)
    assert.equal(reply(always, answer), answer)
  }
  assert.equal(ask(always, edit('/w/a')), undefined)
  const cancelled = { id, result: { outcome: { outcome: 'cancelled' } } }
  assert.deepEqual(always.answered(cancelled), cancelled)
  const other = { id: 9, method: 'session/prompt' }
  assert.equal(always.answered(other), other)
})
