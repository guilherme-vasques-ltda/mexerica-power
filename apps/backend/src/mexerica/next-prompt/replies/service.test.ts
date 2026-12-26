import { expect, mock, test } from 'bun:test'

import { ENGINE } from '@/mexerica/engine/report'

import { replyCatalog } from './models'
import { defaults } from './preferences'
import { suggestReplies } from './service'
import { writingStyle } from './style'

import type { LocalRuntimeInstance } from '@/lib/claude-code-preview/local-runtime-catalog'
import type { ReplySuggestionDeps } from './service'

const userId = 'person'
let asks = 0
const ask = () => ({ userId, channelId: 'chat', messageId: `m${String(++asks)}` })

type Local = LocalRuntimeInstance['local']

const computer = (provider: string, local: Partial<Local> = {}) =>
  ({
    id: 'runtime',
    provider,
    local: { ownerUserId: userId, online: true, ...local },
  }) as unknown as LocalRuntimeInstance

function setup(messageId: string, own = computer(ENGINE)) {
  const drafts: ReplySuggestionDeps['answer'] = async ({ ready }) =>
    (await ready?.()) ? '["Qual fica pronto primeiro?","Obrigado"]' : undefined
  const answer = mock(drafts)
  const deps = {
    settings: mock(async () => ({ preferences: defaults, revision: 'default' })),
    style: mock(async () => ''),
    on: mock(() => Promise.resolve(true)),
    bot: mock(() =>
      Promise.resolve({
        sessionId: 'bot',
        teamId: 'team',
        userId,
        runtimeId: 'runtime',
        initialSessionConfig: { model: 'chosen' },
      }),
    ),
    newest: mock(() =>
      Promise.resolve({
        id: messageId,
        from: 'bot',
        lines: [{ from: 'bot', text: 'Tenho duas versões prontas.' }],
      }),
    ),
    endpoint: mock(() => Promise.resolve({})),
    runtimes: mock(() => Promise.resolve([own])),
    left: mock(() => Promise.resolve(true)),
    reserve: mock(() => Promise.resolve(true)),
    answer,
  }

  return { ...deps, all: deps as unknown as ReplySuggestionDeps }
}

test('the Bot’s own AI is asked once per message, however many windows ask', async () => {
  const one = ask()
  const deps = setup(one.messageId)
  const [first, second] = await Promise.all([
    suggestReplies(one, deps.all),
    suggestReplies(one, deps.all),
  ])

  expect(first).toEqual(['Qual fica pronto primeiro?'])
  expect(second).toEqual(first)
  expect(deps.answer).toHaveBeenCalledTimes(1)
  expect(deps.answer.mock.calls[0]?.[0]).toMatchObject({
    provider: ENGINE,
    model: 'chosen',
    scope: { teamId: 'team', sessionId: 'bot' },
  })
})

test('off, spent for the day or another newest message: no AI is asked', async () => {
  const one = ask()
  const off = setup(one.messageId)
  const spent = setup(one.messageId)
  const last = setup(one.messageId)
  const moved = setup('newer')

  off.on.mockResolvedValue(false)
  spent.left.mockResolvedValue(false)
  // Another request took the last one meanwhile.
  last.reserve.mockResolvedValue(false)
  for (const deps of [off, spent, last, moved])
    expect(await suggestReplies(one, deps.all)).toEqual([])
  expect(off.answer).not.toHaveBeenCalled()
  expect(moved.answer).not.toHaveBeenCalled()
  expect(spent.answer).not.toHaveBeenCalled()
  // The day's limit is read last: the session opened, and the AI got no text.
  expect(await last.answer.mock.results[0]?.value).toBeUndefined()
  // Nothing was asked, so the same message may still get its suggestions.
  expect(await suggestReplies(one, setup(one.messageId).all)).toHaveLength(1)
})

test('only the person’s own connection writes: never Mexerica’s, a teammate’s or an unproven one', async () => {
  for (const own of [
    computer(ENGINE, { engine: { kind: 'managed' } as Local['engine'] }),
    computer(ENGINE, { ownerUserId: 'teammate' }),
    computer(ENGINE, { shared: { level: 'use' } as unknown as Local['shared'] }),
    computer('codex'),
    // Signed in with a subscription plan.
    computer('claude-code'),
  ]) {
    const one = ask()
    const deps = setup(one.messageId, own)

    expect(await suggestReplies(one, deps.all)).toEqual([])
    expect(deps.reserve).not.toHaveBeenCalled()
    expect(deps.answer).not.toHaveBeenCalled()
  }
  const cloud = ask()
  const deps = setup(cloud.messageId)

  deps.runtimes.mockResolvedValue([])
  expect(await suggestReplies(cloud, deps.all)).toEqual([])
  expect(deps.answer).not.toHaveBeenCalled()
  const key = ask()

  expect(await suggestReplies(key, setup(key.messageId, computer(ENGINE)).all)).toHaveLength(1)
})

test('a Bot on an AI that cannot write them uses another the person connected, on its own model', async () => {
  const one = ask()
  const deps = setup(one.messageId, computer('codex'))
  const offline = { ...computer(ENGINE, { online: false }), id: 'offline' }
  const keyed = { ...computer(ENGINE), id: 'keyed' }

  deps.runtimes.mockResolvedValue([computer('codex'), offline, keyed])
  expect(await suggestReplies(one, deps.all)).toHaveLength(1)
  expect(deps.endpoint).toHaveBeenCalledWith('team', 'keyed', userId, 'transport')
  expect(deps.answer.mock.calls[0]?.[0]).toMatchObject({
    provider: ENGINE,
    model: undefined,
  })
})

test('a message with the Bot’s own buttons gets no suggestions', async () => {
  const one = ask()
  const deps = setup(one.messageId)

  deps.newest.mockResolvedValue({
    id: one.messageId,
    from: 'bot',
    lines: [{ from: 'bot', text: 'Pronto. :codex-followup[Rodar]{prompt="Rode"}' }],
  })
  expect(await suggestReplies(one, deps.all)).toEqual([])
  expect(deps.answer).not.toHaveBeenCalled()
})

test('the AI waits 0.6 s from the Bot’s message and is not asked if another one arrives', async () => {
  const one = ask()
  const deps = setup(one.messageId)
  const newest = (id: string, sentAt: number) =>
    Promise.resolve({
      id,
      from: 'bot',
      sentAt: new Date(sentAt).toISOString(),
      lines: [{ from: 'bot', text: 'Tenho duas versões prontas.' }],
    })
  const sentAt = Date.now()
  let words: boolean | undefined

  deps.newest.mockImplementation(() => newest(one.messageId, sentAt))
  deps.answer.mockImplementation(async ({ ready }) => {
    words = await ready?.()

    return words ? '["Qual fica pronto primeiro?"]' : undefined
  })
  expect(await suggestReplies(one, deps.all)).toHaveLength(1)
  expect(Date.now() - sentAt).toBeGreaterThanOrEqual(595)
  const passing = ask()

  deps.newest.mockImplementation(() =>
    newest(Date.now() - later < 300 ? passing.messageId : 'newer', later),
  )
  const later = Date.now()

  expect(await suggestReplies(passing, deps.all)).toEqual([])
  expect(words).toBe(false)
  // An older message has already waited.
  const old = ask()
  const start = Date.now()

  deps.newest.mockImplementation(() => newest(old.messageId, start - 5000))
  expect(await suggestReplies(old, deps.all)).toHaveLength(1)
  expect(Date.now() - start).toBeLessThan(300)
})

test('what changes while the session opens sends no text and spends nothing of the day', async () => {
  for (const change of ['on', 'bot', 'newest'] as const) {
    const one = ask()
    const deps = setup(one.messageId)
    let words: boolean | undefined

    deps.answer.mockImplementation(async ({ ready }) => {
      if (change === 'on') deps.on.mockResolvedValue(false)
      if (change === 'bot') deps.bot.mockResolvedValue(undefined as never)
      if (change === 'newest')
        deps.newest.mockResolvedValue({ id: 'newer', from: 'bot', lines: [] })
      words = await ready?.()

      return words ? '["Qual fica pronto primeiro?"]' : undefined
    })
    expect(await suggestReplies(one, deps.all)).toEqual([])
    expect(words).toBe(false)
    expect(deps.reserve).not.toHaveBeenCalled()
    // Nothing was asked, so the same message may still get its suggestions.
    expect(await suggestReplies(one, setup(one.messageId).all)).toHaveLength(1)
  }
})

test('an answer that arrives late, or fails, shows nothing', async () => {
  const late = ask()
  const deps = setup(late.messageId)
  const broken = ask()
  const failing = setup(broken.messageId)

  deps.answer.mockImplementation(async ({ ready }) => {
    await ready?.()
    deps.newest.mockResolvedValue({ id: 'newer', from: 'person', lines: [] })

    return '["Qual fica pronto primeiro?"]'
  })
  failing.answer.mockRejectedValue(new Error('offline'))
  expect(await suggestReplies(late, deps.all)).toEqual([])
  expect(await suggestReplies(broken, failing.all)).toEqual([])
})

test('the switch’s note tells a missing AI from one that cannot write suggestions', async () => {
  const ai = (...list: LocalRuntimeInstance[]) =>
    replyCatalog('team', userId, () => Promise.resolve(list)).then((result) => result.ai)

  expect(await ai()).toBe('missing')
  expect(await ai(computer(ENGINE, { signedIn: false }))).toBe('missing')
  expect(await ai(computer(ENGINE, { ownerUserId: 'teammate' }))).toBe('missing')
  expect(await ai(computer('codex'))).toBe('unsupported')
  expect(await ai(computer('claude-code'))).toBe('unsupported')
  expect(await ai(computer('claude-code'), computer(ENGINE))).toBe('ready')
})

test('only personal models are offered and a pinned model never falls back to another key', async () => {
  const one = ask()
  const key = {
    ...computer(ENGINE, {
      engine: {
        kind: 'card',
        model: 'standard',
        models: ['short', 'short', 'large'],
      } as Local['engine'],
    }),
    id: 'second',
    label: 'Personal',
  }
  const other = computer(ENGINE, { ownerUserId: 'other', engine: key.local.engine })
  const catalog = await replyCatalog('team', userId, async () => [key, other, computer('codex')])

  expect(catalog.models.map((item) => item.model)).toEqual(['short', 'large', 'standard'])
  const deps = setup(one.messageId)

  deps.runtimes.mockResolvedValue([computer(ENGINE), key])
  const preferences = {
    selection: { runtimeId: key.id, model: 'short' },
    prompt: 'Use português.',
    personalize: true,
  }

  deps.settings.mockResolvedValue({ preferences, revision: 'v1' })
  deps.style.mockResolvedValue('very brief replies')
  expect(await suggestReplies(one, deps.all)).toHaveLength(1)
  expect(deps.endpoint).toHaveBeenCalledWith('team', 'second', userId, 'transport')
  const call = deps.answer.mock.calls[0]![0]

  expect(call.model).toBe('short')
  expect(call.system).toContain('Use português.')
  expect(call.system).toContain('very brief replies')
  deps.settings.mockResolvedValue({
    preferences: { ...preferences, personalize: false },
    revision: 'v2',
  })
  expect(await suggestReplies(one, deps.all)).toHaveLength(1)
  expect(deps.answer.mock.calls[1]![0].system).not.toContain('very brief replies')
  expect(deps.style).toHaveBeenCalledTimes(1)
  deps.settings.mockResolvedValue({ preferences, revision: 'v3' })
  deps.runtimes.mockResolvedValue([computer(ENGINE), other])
  expect(await suggestReplies(one, deps.all)).toEqual([])
  expect(deps.answer).toHaveBeenCalledTimes(2)
})

test('style requires three distinct replies and returns only writing habits', () => {
  const replies = [
    'já revisei',
    'mande outra',
    'já revisei ',
    'texto\ncolado',
    '@pessoa',
    'https://example.org',
  ]

  expect(writingStyle(replies)).toBe('')
  expect(writingStyle([...replies, 'qual das duas'])).toBe(
    'very brief replies, lowercase openings, no final punctuation on statements',
  )
  expect(writingStyle(['再试一次。', '可以看一下吗。', '现在试试。'])).toBe(
    'very brief replies, a final period on statements',
  )
})

test('old settings cannot spend an extra call or leak a late draft', async () => {
  for (const before of [true, false]) {
    const one = ask()
    const deps = setup(one.messageId)

    deps.answer.mockImplementation(async ({ ready }) => {
      if (!before) await ready?.()
      deps.settings.mockResolvedValue({ preferences: defaults, revision: 'changed' })
      if (before) await ready?.()

      return '["Qual fica pronto primeiro?"]'
    })
    expect(await suggestReplies(one, deps.all)).toEqual([])
    expect(deps.reserve).toHaveBeenCalledTimes(before ? 0 : 1)
  }
})
