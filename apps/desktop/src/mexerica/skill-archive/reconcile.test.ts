// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { runSkillArchive } from './reconcile'

test('selects only confirmed refusals for a new attempt', async () => {
  const targets = ['saved', 'blocked', 'lost'].map((name) => ({ name, version: '0:' }))
  const changed: string[][] = []
  const run = (selection: typeof targets) =>
    runSkillArchive(
      true,
      selection,
      async ({ targets: requested }) => {
        changed.push(requested.map((item) => item.name))

        return {
          results: requested.map(({ name }) => ({
            name,
            status: name === 'saved' ? 'applied' : name === 'blocked' ? 'refused' : 'unconfirmed',
          })),
        }
      },
      async ({ names }) => {
        assert.deepEqual(names, ['lost'])

        return { confirmed: [] }
      },
    )

  const first = await run(targets)

  assert.deepEqual(first.applied, new Set(['saved']))
  assert.deepEqual(first.refused, new Set(['blocked']))
  assert.deepEqual(first.unconfirmed, new Set(['lost']))
  await run(targets.filter((item) => first.refused.has(item.name)))
  assert.deepEqual(changed, [['saved', 'blocked', 'lost'], ['blocked']])
})

test('reconciles a lost response by operation ID without resending the write', async () => {
  let mutationId: string | undefined
  let sent = 0
  const result = await runSkillArchive(
    false,
    ['one', 'two'].map((name) => ({ name, version: '4:' })),
    async (input) => {
      sent += 1
      mutationId = input.mutationId
      throw new Error('lost write response')
    },
    async (input) => {
      assert.deepEqual(input, { mutationId, archived: false, names: ['one', 'two'] })

      return { confirmed: ['one'] }
    },
  )

  assert.equal(sent, 1)
  assert.deepEqual(result.applied, new Set(['one']))
  assert.deepEqual(result.refused, new Set())
  assert.deepEqual(result.unconfirmed, new Set(['two']))
})

test('stops dispatching new chunks when the user switches away', async () => {
  let active = true
  let sent = 0

  await runSkillArchive(
    true,
    Array.from({ length: 51 }, (_, i) => ({ name: `s${String(i)}`, version: '0:' })),
    async (input) => {
      active = false
      sent += input.targets.length

      return { results: [] }
    },
    async () => {
      assert.fail('the old scope should no longer be read')
    },
    () => active,
  )

  assert.equal(sent, 50)
})
