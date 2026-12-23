import assert from 'node:assert/strict'
import { test } from 'node:test'

import { getRuntimeStates, publishRuntimeStates } from '../../lib/agentRuntimeStates.ts'

import { silentChat } from './chat.ts'

import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

/** What the app reads about a Bot, whether or not its chat is on screen. */
const read = (bot: string, phase: string, state: RuntimeExecution['state'] = 'active') =>
  publishRuntimeStates([[bot, { state, phase }]])

const silent = (...bots: string[]) =>
  silentChat(
    true,
    bots.map((bot) => [bot, getRuntimeStates().get(bot)!] as const),
  )

test('a chat is silent only while every Bot answering a person has shown nothing', () => {
  read('a', 'working')
  read('b', 'starting')
  assert.equal(silent('a'), true)
  assert.equal(silent('a', 'b'), true)
  // Nobody answering, or a Bot already posted after the person.
  assert.equal(silent(), false)
  assert.equal(silentChat(false, [['a', getRuntimeStates().get('a')!]]), false)
  // A session still being prepared has its own words, and is no sign from the AI.
  read('c', 'preparing')
  assert.equal(silent('c'), false)
  read('c', 'working')
  assert.equal(silent('c'), true)
})

test('a sign read with the chat closed still counts, until that turn ends', () => {
  // A tool ran and ended with nobody looking: the Bot is back to a bare "working".
  read('d', 'running_tools')
  read('d', 'working')
  read('e', 'working')
  assert.equal(silent('d'), false)
  assert.equal(silent('e', 'd'), false)
  // The next turn starts over.
  read('d', 'idle', 'idle')
  read('d', 'working')
  assert.equal(silent('d'), true)
  // So does one whose end fell between two reads: a turn not yet picked up has shown nothing.
  read('d', 'thinking')
  read('d', 'starting')
  read('d', 'working')
  assert.equal(silent('d'), true)
})
