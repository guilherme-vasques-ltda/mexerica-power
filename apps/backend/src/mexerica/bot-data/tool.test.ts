import { afterEach, expect, test } from 'bun:test'

import { mexericaBotDataEnabled } from '@/config/mexerica-bot-data'
import { refusal } from '@/lib/agent/devices/local-runtime/socket-capabilities'

import { SUPPORTED_LANGUAGES } from '../error-copy'

import consentCopy from './consent-copy.json'
import { botDataToolModule, consentLine } from './tool'

import type { BotDataRequest } from './device'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx = {
  userId: 'ana',
  teamId: 'team-1',
  sessionId: 'chat-1',
  turnKey: 'turn-1',
  locale: 'pt-BR',
} as PreviewToolContext
const create = {
  op: 'create',
  dataset: 'reading',
  name: 'Leituras',
  unit: 'páginas',
  source: 'Informado por você',
  purpose: 'Acompanhar a leitura diária',
  labels: { club: 'Clube do livro' },
}
const mac = { deviceId: 'mac', label: 'Mac' }
const pc = { deviceId: 'pc', label: 'PC' }

function setup(over: NonNullable<Parameters<typeof botDataToolModule>[0]> = {}) {
  const sent: { deviceId: string; message: BotDataRequest }[] = []
  const asked: string[] = []
  const module = botDataToolModule({
    enabled: () => true,
    turn: async () => true,
    bot: async () => ({ sessionId: 'bot-1', name: 'Flora' }),
    computers: async () => [mac],
    ask: async (deviceId, _team, message) => {
      sent.push({ deviceId, message })

      return { result: { ok: true } }
    },
    consent: async (_ctx, line) => {
      asked.push(line)

      return 'approved'
    },
    ...over,
  })
  const run = (args: Record<string, unknown>) => module.handlers(ctx).local_data!(args)

  return { module, run, sent, asked }
}

const KEY = 'MEXERICA_BOT_DATA'
const saved = process.env[KEY]

afterEach(() => {
  if (saved === undefined) delete process.env[KEY]
  else process.env[KEY] = saved
})

test('on for everyone by default; the emergency switch takes the tool away', () => {
  delete process.env[KEY]
  expect(mexericaBotDataEnabled()).toBe(true)
  process.env[KEY] = 'false'
  expect(mexericaBotDataEnabled()).toBe(false)
  expect(setup({ enabled: () => false }).module.definitions).toEqual([])
})

test('starting a dataset asks the person in their language, then sends the computer its frame', async () => {
  const { run, sent, asked } = setup()

  expect((await run(create)).isError).toBeFalsy()
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain('Flora')
  expect(asked[0]).toContain(create.purpose)
  expect(asked[0]).not.toContain('Allow')
  expect(sent).toEqual([
    {
      deviceId: 'mac',
      message: {
        owner: 'ana',
        scope: {
          team: 'team-1',
          bot: 'bot-1',
          botName: 'Flora',
          conversation: 'chat-1',
          turn: 'turn-1',
        },
        request: create,
      },
    },
  ])
  await run({ op: 'list' })
  expect(asked).toHaveLength(1)
})

test('nothing reaches the computer without the person, their yes, or with a secret', async () => {
  const refused = [
    [setup({ turn: async () => false }), create],
    [setup({ bot: async () => null }), create],
    [setup({ consent: async () => 'rejected' }), create],
    [setup({ consent: async () => 'unanswered' }), create],
    [setup(), { ...create, unit: undefined }],
    [setup(), { ...create, labels: { club: 'senha: hunter2222' } }],
    [setup(), { ...create, purpose: undefined }],
    [setup(), { op: 'remove', dataset: 'reading' }],
    [setup(), { op: 'save', dataset: 'reading', key: 'club', date: '2026-12-22', value: 1.5 }],
  ] as const

  for (const [{ run, sent }, args] of refused) {
    expect((await run(args)).isError).toBe(true)
    expect(sent).toEqual([])
  }
})

test('a Bot uses the computer it runs on; elsewhere, the only one or the one the person chose', async () => {
  const both = { computers: async () => [mac, pc] }
  const home = { bot: async () => ({ sessionId: 'b', name: 'B', runtimeId: 'local_ana_pc' }) }
  const at = async (s: ReturnType<typeof setup>, device?: string) => {
    const { isError } = await s.run({ op: 'list', ...(device ? { device } : {}) })

    return isError ? null : s.sent[0]?.deviceId
  }

  expect(await at(setup())).toBe('mac')
  expect(await at(setup({ ...both, ...home }))).toBe('pc')
  expect(await at(setup(home))).toBeNull()
  expect(await at(setup(both))).toBeNull()
  expect(await at(setup(both), 'pc')).toBe('pc')
  expect(await at(setup({ computers: async () => [] }))).toBeNull()
})

test('a computer that went away is never reported as saved', async () => {
  const { run } = setup({ ask: async () => null })
  const result = await run({ op: 'list' })

  expect(result.isError).toBe(true)
})

test('an older Desktop refuses the stream', () => {
  const target = {
    userId: 'a',
    actorId: 'a',
    deviceId: 'd',
    teamId: 't',
    purpose: 'botData',
  } as const

  expect(refusal({} as never, target)).toBe('capability_missing')
  expect(refusal({ botDataDevice: true } as never, target)).toBeUndefined()
})

test('the card speaks every language the apps ship', () => {
  for (const language of SUPPORTED_LANGUAGES) {
    expect(Object.keys(consentCopy)).toContain(language)
    const line = consentLine(language, {
      bot: 'Flora',
      computer: 'Mac',
      name: 'Leituras',
      unit: 'páginas',
      purpose: 'x',
    })

    for (const text of ['Flora', 'Mac', 'Leituras', 'páginas']) expect(line).toContain(text)
    expect(line).not.toContain('{')
  }
})
