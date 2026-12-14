import { describe, expect, test } from 'bun:test'

import { queuedRun } from './queued-run'

/** A conversation's queue and running turn, moved by the test one poll at a time. */
function session() {
  const state = {
    queued: true,
    run: 'run-busy' as string | null,
    taken: true,
    actor: 'person',
    over: false,
    polls: 0,
  }
  const steps: (() => void)[] = []
  const followed = queuedRun({
    userId: 'person',
    sessionId: 'conv-1',
    messageId: 'msg-1',
    taken: () => Promise.resolve(state.taken),
    over: () => state.over,
    pollMs: 1,
    startMs: 40,
    queued: (_userId, _sessionId, messageId) => {
      state.polls++
      steps.shift()?.()

      return Promise.resolve(messageId === 'msg-1' && state.queued)
    },
    running: () =>
      Promise.resolve(state.run ? { streamId: state.run, actorUserId: state.actor } : null),
  })

  return { state, steps, followed }
}

describe('the run that took a message queued behind a busy turn', () => {
  test('the turn the queue started for it, once that turn is over, never the busy one', async () => {
    const { state, followed } = session()
    let settled: string | null | undefined

    void followed.then((runId) => {
      settled = runId
    })
    await Bun.sleep(10)
    expect(settled).toBeUndefined()
    state.run = null
    state.queued = false
    await Bun.sleep(10)
    state.run = 'run-queued'
    await Bun.sleep(10)
    expect(settled).toBeUndefined()
    state.run = null
    expect(await followed).toBe('run-queued')
  })

  test('the turn that was already running is never its run: its answer is to what came before', async () => {
    const { state, followed } = session()

    await Bun.sleep(5)
    state.queued = false
    await Bun.sleep(10)
    state.run = 'run-later'
    expect(await followed).toBeNull()
  })

  test('a turn someone else started is never its run', async () => {
    const { state, followed } = session()

    await Bun.sleep(5)
    state.run = 'run-teammate'
    state.actor = 'teammate'
    state.queued = false
    await Bun.sleep(10)
    state.run = null
    expect(await followed).toBeNull()
  })

  test('a message the conversation does not hold by its id has no run: nothing is guessed', async () => {
    const { state, followed } = session()

    state.taken = false
    await Bun.sleep(5)
    state.run = 'run-queued'
    state.queued = false
    await Bun.sleep(10)
    state.run = null
    expect(await followed).toBeNull()
  })

  test('no turn showing after the message left the queue is no run', async () => {
    const { state, followed } = session()

    state.run = null
    state.queued = false
    expect(await followed).toBeNull()
  })

  test('a call that ended stops waiting, in the queue or behind the turn', async () => {
    const waiting = session()

    await Bun.sleep(5)
    waiting.state.over = true
    expect(await waiting.followed).toBeNull()
    const polls = waiting.state.polls

    await Bun.sleep(10)
    expect(waiting.state.polls).toBe(polls)
    const running = session()

    running.state.queued = false
    await Bun.sleep(5)
    running.state.over = true
    expect(await running.followed).toBeNull()
  })
})
