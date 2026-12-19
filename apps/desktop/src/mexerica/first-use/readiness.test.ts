import assert from 'node:assert/strict'
import { test } from 'node:test'

import { computerLink, hasAi, nextStep } from './readiness.ts'

import type { LocalRuntimeState } from '../../api/device-types.ts'
import type { RuntimeInstance } from '../../types/runtime.ts'

const state = (overrides: Partial<LocalRuntimeState> = {}, signedIn?: 'claude-code') =>
  ({
    agents: {
      'claude-code': {
        cli: signedIn ? { installed: true, loggedIn: true } : { installed: false },
      },
      codex: { cli: { installed: false } },
    },
    workspace: null,
    userId: 'user-1',
    connection: 'online',
    ...overrides,
  }) as unknown as LocalRuntimeState

const instance = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 'runtime-1',
    provider: 'claude-code',
    status: 'active',
    local: { signedIn: true, online: true },
    ...overrides,
  }) as unknown as RuntimeInstance

const none = new Set<string>()

test('the computer is ready online, waiting while it dials, and down when it let go', () => {
  assert.equal(computerLink(undefined), 'connecting')
  assert.equal(computerLink(state({ userId: null })), 'connecting')
  assert.equal(computerLink(state({ connection: 'online' })), 'ready')
  assert.equal(computerLink(state({ connection: 'reconnecting' })), 'connecting')
  assert.equal(computerLink(state({ connection: 'superseded' })), 'down')
  assert.equal(computerLink(state({ connection: 'revoked' })), 'down')
})

test('a signed-in Claude Code or Codex on this computer is an AI, before its runtime lists', () => {
  assert.equal(
    hasAi({
      state: state({}, 'claude-code'),
      instances: [],
      cardRuntimeIds: none,
      mexericaAi: false,
    }),
    true,
  )
  assert.equal(
    hasAi({ state: state(), instances: [], cardRuntimeIds: none, mexericaAi: false }),
    false,
  )
})

test('a teammate’s signed-in agent counts, one that is signed out or deleted does not', () => {
  const sources = { state: state(), cardRuntimeIds: none, mexericaAi: false }

  assert.equal(hasAi({ ...sources, instances: [instance()] }), true)
  assert.equal(hasAi({ ...sources, instances: [instance({ local: { signedIn: false } })] }), false)
  assert.equal(hasAi({ ...sources, instances: [instance({ deletion: { at: 'now' } })] }), false)
  assert.equal(hasAi({ ...sources, instances: [instance({ notReady: true })] }), false)
  assert.equal(hasAi({ ...sources, instances: [instance({ status: 'disabled' })] }), false)
})

test('OpenCode alone is never an AI: it is always signed in, to free third-party models', () => {
  const opencode = instance({ id: 'engine', provider: 'opencode' })

  assert.equal(
    hasAi({ state: state(), instances: [opencode], cardRuntimeIds: none, mexericaAi: false }),
    false,
  )
})

test('an existing OpenCode connection counts, but an IA do Mexerica offer is not a runtime', () => {
  const opencode = instance({ id: 'engine', provider: 'opencode' })

  assert.equal(
    hasAi({
      state: state(),
      instances: [opencode],
      cardRuntimeIds: new Set(['engine']),
      mexericaAi: false,
    }),
    true,
  )
  assert.equal(
    hasAi({ state: state(), instances: [opencode], cardRuntimeIds: none, mexericaAi: true }),
    false,
  )
})

test('next is the AI, then the computer, then the Bot', () => {
  assert.equal(nextStep(false, 'down'), 'ai')
  assert.equal(nextStep(false, 'ready'), 'ai')
  assert.equal(nextStep(true, 'down'), 'computer')
  assert.equal(nextStep(true, 'connecting'), 'computer')
  assert.equal(nextStep(true, 'ready'), 'bot')
})
