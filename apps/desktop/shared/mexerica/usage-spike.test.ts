import assert from 'node:assert/strict'
import test from 'node:test'

import { fetchUsageSpike, parseUsageSpike } from './usage-spike.ts'

const notice = {
  unit: 'cost',
  multiple: 3.7,
  average: 5,
  today: 18.5,
  day: '2026-12-22',
  shown: false,
  conversation: { sessionId: 'chat', title: 'Revisar catálogo' },
}

test('reads what the server sends', () => {
  assert.deepEqual(parseUsageSpike({ enabled: true, notice, later: 1 }), { enabled: true, notice })
  assert.deepEqual(parseUsageSpike({ enabled: false, notice: null }), {
    enabled: false,
    notice: null,
  })
  assert.equal(
    parseUsageSpike({ enabled: true, notice: { ...notice, conversation: null } })?.notice
      ?.conversation,
    null,
  )
})

test('a notice it cannot read is left out, never shown half', () => {
  for (const broken of [
    { ...notice, unit: 'credits' },
    { ...notice, multiple: '3.7' },
    { ...notice, average: 0 },
    { ...notice, today: Number.NaN },
    { ...notice, day: undefined },
    { ...notice, shown: undefined },
    'notice',
  ])
    assert.deepEqual(parseUsageSpike({ enabled: true, notice: broken }), {
      enabled: true,
      notice: null,
    })
  assert.equal(parseUsageSpike(null), null)
  assert.equal(parseUsageSpike({ notice }), null)
})

test('asks only a server that announces it, with the person’s time zone', async () => {
  const paths: string[] = []
  const server = (features: unknown) => async (path: string) => {
    paths.push(path)

    return path === '/agent/bots/capabilities' ? features : { enabled: true, notice }
  }

  for (const old of [{}, null, { usageSpike: 0 }, { usageSpike: true }])
    assert.equal(await fetchUsageSpike('a b', 'America/Sao_Paulo', server(old)), null)
  assert.equal(paths.length, 4)
  assert.deepEqual(await fetchUsageSpike('a b', 'America/Sao_Paulo', server({ usageSpike: 1 })), {
    enabled: true,
    notice,
  })
  assert.equal(paths.at(-1), '/teams/a%20b/usage-spike?timeZone=America%2FSao_Paulo')
})
