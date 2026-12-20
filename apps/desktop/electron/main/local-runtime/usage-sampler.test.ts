import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CLAUDE_USAGE_UNSUPPORTED } from './agent-cli-usage.ts'
import { USAGE_SAMPLE_MS, USAGE_SIGN_IN_FLOOR_MS, freshAgent } from './controller-types.ts'
import { createUsageSampler } from './usage-sampler.ts'

import type { LocalAgentProvider } from './agent-cli.ts'
import type { Agent } from './controller-types.ts'

function sampler(read: () => Promise<unknown>, readTookMs = 0) {
  const agents: Record<LocalAgentProvider, Agent> = {
    'claude-code': freshAgent(),
    codex: freshAgent(),
    grok: freshAgent(),
    antigravity: freshAgent(),
    opencode: freshAgent(),
    dsh: freshAgent(),
    hermes: freshAgent(),
    pi: freshAgent(),
    cursor: freshAgent(),
    codebuddy: freshAgent(),
    minimax: freshAgent(),
    custom: freshAgent(),
  }

  for (const agent of Object.values(agents))
    agent.cli = { installed: true, path: '/bin/x', loggedIn: true }
  let clock = 1_000_000
  let readings = 0

  return {
    agents,
    readings: () => readings,
    advance: (ms: number) => {
      clock += ms
    },
    usage: createUsageSampler(
      agents,
      {
        userEnv: () => Promise.resolve({}),
        readUsage: () =>
          read().finally(() => {
            clock += readTookMs
          }),
      },
      () => {
        readings += 1
      },
      () => clock,
    ),
  }
}

test('a second read inside the interval is skipped, however often it is asked for', async () => {
  let reads = 0
  const h = sampler(() => {
    reads += 1

    return Promise.resolve({ seven_day: { utilization: 1 } })
  })

  // What a crash loop looks like: startProcess samples on every backoff tick.
  for (const delay of [0, 1_000, 2_000, 5_000, 15_000, 30_000]) {
    h.advance(delay)
    await h.usage.sample('claude-code')
  }

  assert.equal(reads, 1)
  h.advance(USAGE_SAMPLE_MS)
  await h.usage.sample('claude-code')
  assert.equal(reads, 2)
})

test('a sign-in earns a read without waiting out the interval', async () => {
  let reads = 0
  const h = sampler(() => {
    reads += 1

    return Promise.resolve({ seven_day: { utilization: 1 } })
  })

  await h.usage.sample('claude-code')
  assert.equal(reads, 1)
  h.agents['claude-code'].cli = { installed: true, path: '/bin/x', loggedIn: false }
  await h.usage.sample('claude-code')
  h.agents['claude-code'].cli = { installed: true, path: '/bin/x', loggedIn: true }
  // Check clicked straight away: still inside the short floor.
  await h.usage.sample('claude-code')
  assert.equal(reads, 1)
  h.advance(USAGE_SIGN_IN_FLOOR_MS)
  await h.usage.sample('claude-code')
  assert.equal(reads, 2)
  // The sign-in is spent: the next read waits out the full interval.
  h.advance(USAGE_SIGN_IN_FLOOR_MS)
  await h.usage.sample('claude-code')
  assert.equal(reads, 2)
})

test('a signed-out agent does not shorten the signed-in one’s interval', async () => {
  let reads = 0
  const h = sampler(() => {
    reads += 1

    return Promise.resolve({ seven_day: { utilization: 1 } })
  })

  h.agents.codex.cli = { installed: true, path: '/bin/x', loggedIn: false }
  await h.usage.sample('claude-code')
  // The 30 s signed-out watch refreshes and samples every provider, for hours.
  for (let tick = 0; tick < 10; tick++) {
    h.advance(USAGE_SIGN_IN_FLOOR_MS)
    await h.usage.sample('claude-code')
    await h.usage.sample('codex')
  }
  assert.equal(reads, 1)
})

test('two overlapping reads become one', async () => {
  let reads = 0
  // Assigned by the executor below, before anything can call it.
  let release!: (value: unknown) => void
  const answer = new Promise((resolve) => {
    release = resolve
  })
  const h = sampler(() => {
    reads += 1

    return answer
  })
  const both = Promise.all([h.usage.sample('claude-code'), h.usage.sample('claude-code')])

  release({ seven_day: { utilization: 1 } })
  await both
  assert.equal(reads, 1)
  assert.equal(h.readings(), 1)
})

test('an answer for an agent that has since restarted is dropped', async () => {
  // Assigned by the executor below, before anything can call it.
  let release!: (value: unknown) => void
  const answer = new Promise((resolve) => {
    release = resolve
  })
  const h = sampler(() => answer)
  const pending = h.usage.sample('claude-code')

  // What stopAgent does, while the read is still out.
  h.agents['claude-code'].generation += 1
  release({ seven_day: { utilization: 1 } })
  await pending

  assert.equal(h.agents['claude-code'].usage, undefined)
  assert.equal(h.agents['claude-code'].usageAt, undefined)
  assert.equal(h.readings(), 0)
})

test('resetting a credential drops both its last reading and its outstanding request', async () => {
  let release!: (value: unknown) => void
  const pending = new Promise((resolve) => {
    release = resolve
  })
  const reading = { seven_day: { utilization: 11 } }
  const unsupported = { usageUnavailable: 'unsupported-credential' }
  let reads = 0
  const h = sampler(
    () => [Promise.resolve(reading), pending, Promise.resolve(unsupported)][reads++]!,
  )

  await h.usage.sample('claude-code')
  assert.equal(h.agents['claude-code'].usage, reading)
  h.advance(USAGE_SAMPLE_MS)
  const beforeReset = h.usage.sample('claude-code')

  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(reads, 2)

  h.usage.reset('claude-code')
  assert.equal(h.agents['claude-code'].usage, undefined)
  assert.equal(h.agents['claude-code'].usageAt, undefined)

  await h.usage.sample('claude-code')
  release(reading)
  await beforeReset

  assert.equal(h.agents['claude-code'].usage, unsupported)
  assert.equal(h.readings(), 2)
  h.usage.stop()
})

test('scheduled sampling replaces stale Claude usage and clears the marker for an expired token', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let response: unknown = { seven_day: { utilization: 12 } }
  const h = sampler(async () => response)

  t.after(() => h.usage.stop())
  for (const provider of Object.keys(h.agents) as LocalAgentProvider[])
    if (provider !== 'claude-code') h.agents[provider].cli = null

  await h.usage.sample('claude-code')
  assert.deepEqual(h.agents['claude-code'].usage, response)
  response = CLAUDE_USAGE_UNSUPPORTED

  h.advance(USAGE_SAMPLE_MS)
  t.mock.timers.tick(USAGE_SAMPLE_MS)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(h.agents['claude-code'].usage, response)
  assert.equal(h.readings(), 2)

  response = undefined
  h.advance(USAGE_SAMPLE_MS)
  t.mock.timers.tick(USAGE_SAMPLE_MS)
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(h.agents['claude-code'].usage, undefined)
  assert.equal(h.agents['claude-code'].usageAt, undefined)
  assert.equal(h.readings(), 3)
})

test('a signed-out CLI is never asked', async () => {
  let reads = 0
  const h = sampler(() => {
    reads += 1

    return Promise.resolve({})
  })

  h.agents.codex.cli = { installed: true, path: '/bin/codex', loggedIn: false }
  await h.usage.sample('codex')
  assert.equal(reads, 0)
})

test('a read that takes time does not push the next one past the interval', async () => {
  let reads = 0
  const h = sampler(() => {
    reads += 1

    return Promise.resolve({ seven_day: { utilization: 1 } })
  }, 9_000)

  await h.usage.sample('claude-code')
  assert.equal(reads, 1)
  // The timer fires one interval after the read started, which is nine seconds
  // after it finished. Stamping the attempt on completion would skip this.
  h.advance(USAGE_SAMPLE_MS - 9_000)
  await h.usage.sample('claude-code')
  assert.equal(reads, 2)
})
