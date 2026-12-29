import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'

import {
  assertChannelModels,
  assertConversationModel,
  assertLoginChoice,
  assertModel,
  iosModelLimitCapabilities,
  limitedLogin,
  limitedOptions,
  modelOf,
} from './guard'
import { modelVerdict, openRouterList, parseOpenRouterList } from './models'

import type { AgentConversation } from '@/lib/agent/db'
import type { Context } from 'hono'

const list = parseOpenRouterList({
  data: [
    { id: 'maker/common', name: 'Common', description: 'A careful assistant.' },
    { id: 'maker/common:free', name: 'Common (free)', description: 'A careful assistant.' },
    { id: 'maker/open', name: 'Open', description: 'An Uncensored writing model.' },
    { id: 'openrouter/auto', name: 'Auto', description: 'Picks a model.' },
  ],
})
const known = () => Promise.resolve(list)
const IOS = 'nuphos-ios/0.85.0'
const OTHERS = ['nuphos-desktop/1', 'nuphos-android/1', 'nuphos-cli/1', undefined]
const was = config.mexericaIosModelLimits

/** Runs the check inside a request from this app and gives back its error code, if any. */
async function from(client: string | undefined, check: (c: Context) => unknown) {
  let code: unknown
  const app = new Hono().get('/', async (c) => {
    try {
      await check(c)
    } catch (error) {
      code = (error as { code?: string }).code
    }

    return c.body(null)
  })

  await app.request('/', client ? { headers: { 'x-atlas-client': client } } : undefined)

  return code
}

beforeEach(() => {
  config.mexericaIosModelLimits = true
})
afterEach(() => {
  config.mexericaIosModelLimits = was
})

describe('which model may be used on the iPhone', () => {
  for (const [model, verdict] of [
    ['openrouter/maker/common', 'allowed'],
    ['openrouter/maker/common:free', 'allowed'],
    ['openrouter/maker/common/high', 'allowed'],
    ['openrouter/Maker/Common', 'allowed'],
    ['openrouter/maker/open', 'unrestricted'],
    ['openrouter/maker/open:free/high', 'unrestricted'],
    ['openrouter/openrouter/auto', 'unknown'],
    ['openrouter/auto', 'unknown'],
    ['openrouter/free', 'unknown'],
    ['openrouter/maker/new', 'unknown'],
    ['mexerica-other-0123456789abcdef/gpt-5', 'unknown'],
    ['claude-opus-5-6', 'allowed'],
    ['high', 'allowed'],
    ['venice/venice-uncensored', 'unrestricted'],
    ['ollama/dolphin-Uncensored:7b/high', 'unrestricted'],
    ['unrestricted/any', 'unrestricted'],
    ['ollama/dolphin3', 'allowed'],
  ] as const)
    test(`${model}: ${verdict}`, () => {
      expect(modelVerdict(model, list)).toBe(verdict)
    })

  test('with no list read, no OpenRouter model is known and the others go on', () => {
    expect(modelVerdict('openrouter/maker/common')).toBe('unknown')
    expect(modelVerdict('claude-opus-5-6')).toBe('allowed')
  })

  test('the list is read once a day, and a failed reading keeps the last good one', async () => {
    let time = 0
    let reads = 0
    let fails = false
    const current = openRouterList(
      () => {
        reads++

        return fails ? Promise.reject(new Error('down')) : Promise.resolve(list)
      },
      () => time,
    )

    expect(await current()).toBe(list)
    await current()
    expect(reads).toBe(1)
    time = 25 * 60 * 60 * 1000
    fails = true
    expect(await current()).toBe(list)
    await Promise.resolve()
    expect(reads).toBe(2)
    expect(await current()).toBe(list)
  })

  test('a list that does not answer holds a message only for a moment', async () => {
    const current = openRouterList(() => new Promise(() => {}), Date.now, 5)

    expect(await current()).toBeUndefined()
  })
})

describe('only the iPhone and iPad, and only when turned on', () => {
  test('a pick that stays out is refused there and accepted by every other app', async () => {
    const pick = (c: Context) => assertModel(c, 'openrouter/maker/open', known)

    expect(await from(IOS, pick)).toBe('model_not_on_ios')
    for (const client of OTHERS) expect(await from(client, pick)).toBeUndefined()
    expect(await from(IOS, (c) => assertModel(c, 'openrouter/maker/common', known))).toBeUndefined()
    config.mexericaIosModelLimits = false
    expect(await from(IOS, pick)).toBeUndefined()
    expect(iosModelLimitCapabilities()).toEqual({})
  })

  test('the picker loses only those models, and keeps the efforts and the current one', async () => {
    const state = {
      options: [
        {
          id: 'model',
          name: 'Model',
          kind: 'model' as const,
          currentValue: 'openrouter/maker/open',
          options: ['openrouter/maker/common', 'openrouter/maker/open', 'openrouter/auto'].map(
            (value) => ({ value, name: value }),
          ),
        },
        {
          id: 'effort',
          name: 'Effort',
          kind: 'effort' as const,
          currentValue: 'high',
          options: [{ value: 'high', name: 'High' }],
        },
      ],
    }

    await from(IOS, async (c) => {
      const { options } = await limitedOptions(c, state, known)

      expect(options[0]!.options.map(({ value }) => value)).toEqual(['openrouter/maker/common'])
      expect(options[0]!.currentValue).toBe('openrouter/maker/open')
      expect(options[1]).toEqual(state.options[1]!)
    })
    await from('nuphos-desktop/1', async (c) => {
      expect(await limitedOptions(c, state, known)).toBe(state)
    })
    expect.assertions(4)
  })

  test('only an OpenRouter model waits for the list', async () => {
    let reads = 0
    const counted = () => {
      reads++

      return known()
    }
    const picker = (value: string, name = value) => ({
      options: [
        {
          id: 'model',
          name: 'Model',
          kind: 'model' as const,
          currentValue: value,
          options: [{ value, name }],
        },
      ],
    })

    await from(IOS, async (c) => {
      await assertModel(c, 'claude-opus-5-6', counted)
      await limitedOptions(c, picker('claude-opus-5-6'), counted)
      expect(reads).toBe(0)
      const { options } = await limitedOptions(c, picker('nano/x1', 'X1 Uncensored'), counted)

      expect(options[0]!.options).toEqual([])
      await assertModel(c, 'openrouter/maker/common', counted)
      expect(reads).toBe(1)
    })
    expect.assertions(3)
  })

  test('a message is refused by the model the agent runs on, and never by another app', async () => {
    const bot = { sessionId: 'bot' } as AgentConversation
    const send = (id: string | undefined, name?: string) => (c: Context) =>
      assertConversationModel(
        c,
        bot,
        'u',
        () => Promise.resolve(id ? { id, name } : undefined),
        known,
      )

    expect(await from(IOS, send('mexerica-other-1/x'))).toBe('model_not_on_ios')
    expect(await from(IOS, send('openrouter/maker/common'))).toBeUndefined()
    expect(await from(IOS, send(undefined))).toBeUndefined()
    // Some say it only in the name the list shows.
    expect(await from(IOS, send('maker/x1', 'X1 Uncensored'))).toBe('model_not_on_ios')
    expect(await from(IOS, send('maker/x1', 'X1'))).toBeUndefined()
    expect(await from('nuphos-desktop/1', send('maker/x1', 'X1 Uncensored'))).toBeUndefined()
    expect(await from('nuphos-android/1', send('mexerica-other-1/x'))).toBeUndefined()
  })

  test('the name comes from what the session last reported, without asking its computer', async () => {
    const running = (name: string) => (c: Context) =>
      assertConversationModel(
        c,
        {
          sessionId: 'bot',
          claudeCodePreview: {
            sessionConfig: [
              {
                id: 'model',
                name: 'Model',
                kind: 'model',
                currentValue: 'maker/x1',
                options: [{ value: 'maker/x1', name }],
              },
            ],
          },
        } as unknown as AgentConversation,
        'u',
      )

    expect(await from(IOS, running('X1 Uncensored'))).toBe('model_not_on_ios')
    expect(await from(IOS, running('X1'))).toBeUndefined()
  })

  test('where nobody picked a model, the computer’s default is checked, by id and by name', async () => {
    const starting = (id: string, name: string) => (c: Context) =>
      assertConversationModel(
        c,
        { teamId: 't', runtimeId: 'r' },
        'u',
        (conversation, viewer) =>
          modelOf(conversation, viewer, () =>
            Promise.resolve({
              models: [
                { id: 'maker/other', name: 'Other' },
                { id, name },
              ],
              controls: { modelId: id, effort: [], fast: [] },
            }),
          ),
        known,
      )

    expect(await from(IOS, starting('maker/x-uncensored', 'X'))).toBe('model_not_on_ios')
    expect(await from(IOS, starting('maker/x1', 'X1 Uncensored'))).toBe('model_not_on_ios')
    expect(await from(IOS, starting('maker/x1', 'X1'))).toBeUndefined()
    expect(await from('nuphos-desktop/1', starting('maker/x-uncensored', 'X'))).toBeUndefined()
  })

  test('“Other compatible AI” is neither offered nor taken there', async () => {
    const status = {
      step: {
        kind: 'choose' as const,
        message: 'Pick',
        options: [
          { value: 'mexerica-card:openrouter', label: 'OpenRouter' },
          { value: 'mexerica-card:other', label: 'Other' },
          { value: 'some-provider', label: 'Unrestricted' },
        ],
      },
    }

    await from(IOS, (c) => {
      expect(limitedLogin(c, status).step.options.map(({ value }) => value)).toEqual([
        'mexerica-card:openrouter',
      ])
    })
    const choose = (c: Context) => {
      assertLoginChoice(c, 'mexerica-card:other')
    }

    expect(await from(IOS, choose)).toBe('model_not_on_ios')
    expect(await from('nuphos-desktop/1', choose)).toBeUndefined()
    expect.assertions(3)
  })

  test('a private chat checks its agent, a group only the ones a post wakes by name', async () => {
    const checked = async (client: string, agents: string[], mentions?: unknown) => {
      const ids: string[] = []

      await from(client, (c) =>
        assertChannelModels(c, { agentSessionIds: agents }, mentions, 'u', (_c, id) => {
          ids.push(id)

          return Promise.resolve()
        }),
      )

      return ids
    }
    const named = [
      { id: 'b', mode: 'wake' },
      { id: 'a', mode: 'reference' },
      { id: 'stranger', mode: 'wake' },
    ]

    expect(await checked(IOS, ['a'])).toEqual(['a'])
    expect(await checked(IOS, ['a', 'b'])).toEqual([])
    expect(await checked(IOS, ['a', 'b'], named)).toEqual(['b'])
    expect(await checked('nuphos-desktop/1', ['a'])).toEqual([])
  })
})
