import { describe, expect, test } from 'bun:test'

import { memoryNumberStore } from './numbers'
import { turnOff } from './service-types'
import { sessionSealKeys } from './session-crypto'
import { memorySealedRows, sealedSessionVault } from './session-vault'

const keys = sessionSealKeys('a'.repeat(64))

describe('removing a number retires its inbox', () => {
  test('the inbox is retired before the number goes, so nothing is left for a later bot', async () => {
    const numbers = memoryNumberStore()
    const steps: string[] = []
    const deps = {
      numbers: {
        ...numbers,
        remove: async (botId: string, generation: number) => {
          steps.push('remove')

          return numbers.remove(botId, generation)
        },
      },
      vault: sealedSessionVault(memorySealedRows(), () => keys),
      inbox: {
        wipe: async (botId: string, upTo?: number) => {
          steps.push(`wipe:${botId}:${upTo}`)
        },
      } as never,
    }
    const number = await numbers.ensure({ botId: 'bot1', teamId: 't', ownerId: 'o' })

    await turnOff(deps, number, true)
    expect(steps).toEqual(['wipe:bot1:0', 'remove'])
    expect(await numbers.get('bot1')).toBeNull()
    steps.length = 0
    await turnOff(deps, { ...number, generation: 1 }, false)
    expect(steps).toEqual([])
  })
})
