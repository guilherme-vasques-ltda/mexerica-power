import { describe, expect, test } from 'bun:test'

import { memoryNumberStore } from './numbers'
import { turnOff } from './service-types'
import { memorySealedRows, sealedSessionVault } from './session-vault'
import { sessionSealKeys } from './session-crypto'

const keys = sessionSealKeys('a'.repeat(64))

describe('removing a number wipes its inbox', () => {
  test('only the call that removed this generation wipes; a restored bot keeps its inbox', async () => {
    const numbers = memoryNumberStore()
    const wiped: string[] = []
    const deps = {
      numbers,
      vault: sealedSessionVault(memorySealedRows(), () => keys),
      inbox: {
        wipe: async (botId: string) => {
          wiped.push(botId)
        },
      } as never,
    }
    const number = await numbers.ensure({ botId: 'bot1', teamId: 't', ownerId: 'o' })

    await turnOff(deps, number, true)
    expect(wiped).toEqual(['bot1'])
    const restored = await numbers.ensure({ botId: 'bot1', teamId: 't', ownerId: 'o' })

    expect(restored.generation).toBe(1)
    await turnOff(deps, number, true)
    expect(wiped).toEqual(['bot1'])
    expect(await numbers.get('bot1')).not.toBeNull()
  })
})
