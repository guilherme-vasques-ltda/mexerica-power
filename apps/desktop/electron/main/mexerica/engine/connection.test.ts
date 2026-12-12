import assert from 'node:assert/strict'
import { test } from 'node:test'

import { config, setup } from './test-host.ts'

const { managedTurn } = await import('./grant.ts')

for (const kind of ['direct', 'card']) {
  test(`a managed turn cannot start a ${kind} session`, async (t) => {
    const resolve = t.mock.fn(() => {
      throw new Error('Unexpected card access')
    })
    const { host, id, identity } = setup(t, {
      cards: {
        bind: () => ({ kind: 'card', sourceInstanceId: 'demo', ref: 'ref', model: 'demo' }),
        resolve,
      },
    })

    if (kind === 'card') await host.connectCard(id, 'demo', 'demo')
    else await host.connect(id, config, 'demo')
    const grant = managedTurn(identity, id, 'one', {
      'dev.openab/credentials': { MEXERICA_AI_TOKEN: 'demo' },
    })
    const text = t.mock.fn()

    await assert.rejects(
      host.turn(id, { conversation: 'one', prompt: 'test', text, grant }),
      /Connect/,
    )
    assert.equal(text.mock.callCount(), 0)
    assert.equal(resolve.mock.callCount(), 0)
    assert.throws(() => grant.claim(identity, id, 'one'))
  })
}
