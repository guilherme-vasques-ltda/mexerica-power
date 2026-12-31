import assert from 'node:assert/strict'
import { test } from 'node:test'

import { returnToCall } from './return-to-call.ts'

import type { CallState } from './state'

const call = (patch: Partial<CallState> = {}): CallState => ({
  sessionId: 'conversa-a',
  teamId: 'loja',
  provider: 'openai',
  phase: 'live',
  muted: true,
  card: false,
  ...patch,
})

function setup() {
  const state = { call: call() as CallState | null, team: 'loja', allowed: true }
  const opened: string[] = []
  const asked: string[] = []
  let refused = 0
  let during = () => {}

  return {
    state,
    opened,
    asked,
    refusals: () => refused,
    whileAsking: (change: () => void) => {
      during = change
    },
    run: () =>
      returnToCall({
        call: () => state.call,
        currentTeamId: () => state.team,
        confirmAccess: (sessionId, teamId) => {
          asked.push(`${teamId}/${sessionId}`)
          during()

          return Promise.resolve(state.allowed)
        },
        open: (sessionId, teamId) => {
          opened.push(`${teamId}/${sessionId}`)
        },
        refused: () => {
          refused += 1
        },
      }),
  }
}

test('opens the very conversation of the call, after asking the server', async () => {
  const it = setup()

  await it.run()
  assert.deepEqual(it.asked, ['loja/conversa-a'])
  assert.deepEqual(it.opened, ['loja/conversa-a'])
  assert.equal(it.state.call?.muted, true)
})

test('lost access opens nothing and says so', async () => {
  const it = setup()

  it.state.allowed = false
  await it.run()
  assert.deepEqual(it.opened, [])
  assert.equal(it.refusals(), 1)
})

test('another team on screen is refused without asking the server', async () => {
  const it = setup()

  it.state.team = 'agencia'
  await it.run()
  assert.deepEqual(it.asked, [])
  assert.deepEqual(it.opened, [])
  assert.equal(it.refusals(), 1)
})

test('a team changed while the server answered opens nothing', async () => {
  const it = setup()

  it.whileAsking(() => {
    it.state.team = 'agencia'
  })
  await it.run()
  assert.deepEqual(it.opened, [])
  assert.equal(it.refusals(), 1)
})

test('a call that ended between the click and the answer opens nothing', async () => {
  for (const gone of [null, call({ phase: 'ended' }), call({ sessionId: 'conversa-b' })]) {
    const it = setup()

    it.whileAsking(() => {
      it.state.call = gone
    })
    await it.run()
    assert.deepEqual(it.opened, [])
    assert.equal(it.refusals(), 0)
  }
})
