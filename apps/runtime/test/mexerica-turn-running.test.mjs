import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import {
  trackTurns,
  TURN_FILE,
  turnPlace,
  turnStarted,
  turnStopped,
} from '../image/mexerica/turn-running.mjs'

const root = mkdtempSync(join(tmpdir(), 'mexerica-turn-'))
const file = join(root, TURN_FILE)

turnPlace(root)
test.after(() => rmSync(root, { recursive: true, force: true }))

test('the mark is there from the start of an answer to the end of the last one', () => {
  const first = turnStarted()
  const second = turnStarted()
  const mark = JSON.parse(readFileSync(file, 'utf8'))

  assert.equal(mark.pid, process.pid)
  assert.ok(existsSync(mark.ffmpeg))
  first()
  assert.ok(existsSync(file))
  second()
  assert.equal(existsSync(file), false)
})

test('a place the conversation gets during an answer has the mark too', () => {
  const late = join(root, 'late')

  mkdirSync(late)
  const end = turnStarted()

  turnPlace(late)
  assert.ok(existsSync(join(late, TURN_FILE)))
  end()
  assert.equal(existsSync(join(late, TURN_FILE)), false)
})

test('Stop takes the mark away at once, and the stopped answer ending keeps the next one', async () => {
  const waiting = []
  const agent = {
    prompt: () => new Promise((resolve) => waiting.push(resolve)),
    cancel: () => assert.equal(existsSync(file), false),
  }

  trackTurns(agent)
  trackTurns(agent)
  const stopped = agent.prompt()

  assert.ok(existsSync(file))
  agent.cancel()
  const next = agent.prompt()

  waiting.shift()()
  await stopped
  assert.ok(existsSync(file))
  waiting.shift()()
  await next
  assert.equal(existsSync(file), false)
  turnStopped()
})
