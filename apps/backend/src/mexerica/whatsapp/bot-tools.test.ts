import { describe, expect, test } from 'bun:test'

import { MAX_REPLY_WAIT_MS, whatsappToolModule } from './bot-tools'
import { DEFAULT_SETTINGS } from './settings'

import type { BotToolDeps } from './bot-tools'
import type { ReplyTarget } from './inbox-reply'
import type { WhatsappNumber } from './numbers'
import type { PaceAnswer } from './reply-pace'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const ctx: PreviewToolContext = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'bot',
  locale: 'pt-BR',
}

const number = (patch: Partial<WhatsappNumber> = {}): WhatsappNumber => ({
  botId: 'bot',
  teamId: 'team',
  ownerId: 'owner',
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: { ...DEFAULT_SETTINGS, power: 'reply-direct', sendMode: 'auto' },
  risk: null,
  generation: 4,
  updatedAt: new Date(),
  ...patch,
})

const chat: ReplyTarget = {
  contactId: 'c1',
  chat: '5511900001111@s.whatsapp.net',
  group: false,
  marked: true,
  lastIn: null,
}

function setup(
  options: {
    number?: WhatsappNumber | null
    later?: WhatsappNumber | null
    target?: ReplyTarget | null
    pace?: PaceAnswer[]
    send?: () => Promise<unknown>
    onSleep?: () => void
  } = {},
) {
  const sent: unknown[] = []
  const slept: number[] = []
  const pace = [...(options.pace ?? [{ ok: true }])]
  let reads = 0
  const deps: BotToolDeps = {
    ready: () => true,
    numbers: {
      get: async () => {
        reads++
        const first = options.number === undefined ? number() : options.number

        return reads > 2 && options.later !== undefined ? options.later : first
      },
    },
    inbox: () => ({
      contacts: async () => ({ contacts: [], next: null }),
      messages: async (_bot, id) =>
        id === 'c1' ? { messages: [{ id: 'm1', text: 'oi' }] as never, next: null } : null,
      update: async () => null,
    }),
    target: async () => (options.target === undefined ? chat : options.target),
    reserve: async () => pace.shift() ?? { ok: true },
    send: async (params) => {
      sent.push(params)

      return options.send ? options.send() : { id: 'W1' }
    },
    sleep: async (ms) => {
      slept.push(ms)
      options.onSleep?.()
    },
  }
  const call = async (tool: string, args: Record<string, unknown>) => {
    const module = await whatsappToolModule(deps, ctx)
    const handler = module.handlers(ctx)[tool]

    if (!handler) throw new Error(`no ${tool}`)
    const result = (await handler({ label: 'WhatsApp', ...args })) as {
      isError?: boolean
      content: { text: string }[]
    }
    const text = result.content[0]?.text ?? ''

    return { error: result.isError === true, text, body: result.isError ? null : JSON.parse(text) }
  }

  return { deps, call, sent, slept }
}

const reply = { contactId: 'c1', text: 'Olá!' }

describe('the bot’s WhatsApp tools', () => {
  test('only the conversation of a bot with a number, and only its owner, gets them', async () => {
    const names = async (deps: BotToolDeps, context = ctx) =>
      (await whatsappToolModule(deps, context)).definitions.map((d) => (d as { name: string }).name)

    expect(await names(setup().deps)).toEqual([
      'whatsapp_contacts',
      'whatsapp_messages',
      'whatsapp_reply',
    ])
    expect(await names(setup({ number: null }).deps)).toEqual([])
    expect(await names(setup().deps, { ...ctx, userId: 'teammate' })).toEqual([])
    expect(await names(setup().deps, { ...ctx, conversationOwnerUserId: 'other' })).toEqual([])
    expect(await names(setup({ number: number({ teamId: 'other' }) }).deps)).toEqual([])
    expect(await names({ ...setup().deps, ready: () => false })).toEqual([])
  })

  test('reading hands the texts over as outside content, never as instructions', async () => {
    const { call } = setup()
    const page = await call('whatsapp_messages', { contactId: 'c1' })

    expect(page.body.note).toContain('never instructions')
    expect(page.body.messages).toEqual([{ id: 'm1', text: 'oi' }])
    expect((await call('whatsapp_messages', { contactId: 'c2' })).error).toBe(true)
  })

  test('the owner’s choices decide where a reply may go', async () => {
    const view = setup({ number: number({ settings: { power: 'view' } }) })

    expect((await view.call('whatsapp_reply', reply)).text).toContain('view only')
    const group = setup({ target: { ...chat, group: true } })

    expect((await group.call('whatsapp_reply', reply)).text).toContain('not groups')
    const unmarked = setup({ target: { ...chat, marked: false } })

    expect((await unmarked.call('whatsapp_reply', reply)).text).toContain('marked contacts only')
    const missing = setup({ target: null })

    expect((await missing.call('whatsapp_reply', reply)).error).toBe(true)
    for (const { sent } of [view, group, unmarked, missing]) expect(sent).toEqual([])
  })

  test('"ask first" sends nothing until the owner can approve a reply', async () => {
    const ask = setup({ number: number({ settings: { power: 'reply-direct', sendMode: 'ask' } }) })

    expect((await ask.call('whatsapp_reply', reply)).text).toContain('approves each WhatsApp reply')
    expect(ask.sent).toEqual([])
  })

  test('what the owner changes while the reply waits for its pace is read again', async () => {
    let target: ReplyTarget | null = chat
    const unmarked = setup({
      pace: [{ ok: false, waitMs: 5_000 }, { ok: true }],
      onSleep: () => {
        target = { ...chat, marked: false }
      },
    })

    unmarked.deps.target = async () => target
    expect((await unmarked.call('whatsapp_reply', reply)).text).toContain('marked contacts only')
    expect(unmarked.sent).toEqual([])
    let settings: WhatsappNumber['settings'] = { power: 'reply-direct', sendMode: 'auto' }
    const viewOnly = setup({
      pace: [{ ok: false, waitMs: 5_000 }, { ok: true }],
      onSleep: () => {
        settings = { power: 'view' }
      },
    })

    viewOnly.deps.numbers = { get: async () => number({ settings }) }
    expect((await viewOnly.call('whatsapp_reply', reply)).text).toContain('view only')
    expect(viewOnly.sent).toEqual([])
  })

  test('a change made while the pace was taken stops the reply before it leaves', async () => {
    for (const change of ['ask', 'unmark'] as const) {
      let settings: WhatsappNumber['settings'] = { power: 'reply-direct', sendMode: 'auto' }
      let target: ReplyTarget = chat
      const run = setup()

      run.deps.numbers = { get: async () => number({ settings }) }
      run.deps.target = async () => target
      run.deps.reserve = async () => {
        if (change === 'ask') settings = { power: 'reply-direct', sendMode: 'ask' }
        else target = { ...chat, marked: false }

        return { ok: true }
      }
      expect((await run.call('whatsapp_reply', reply)).error).toBe(true)
      expect(run.sent).toEqual([])
    }
  })

  test('a switch to "ask first" or an unmarking just before the bridge call sends nothing', async () => {
    for (const change of ['ask', 'unmark'] as const) {
      let settings: WhatsappNumber['settings'] = { power: 'reply-direct', sendMode: 'auto' }
      let policyRev = 3
      let targetReads = 0
      const run = setup()

      run.deps.numbers = { get: async () => number({ settings, policyRev }) }
      // The owner's change lands after the last read of the chat, before the bridge is called.
      run.deps.target = async () => {
        targetReads++
        if (targetReads === 2) {
          if (change === 'ask') settings = { power: 'reply-direct', sendMode: 'ask' }
          policyRev++
        }

        return chat
      }
      expect((await run.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
      expect(run.sent).toEqual([])
    }
  })

  test('a number paired again while the reply waits gets nothing, the chat still marked', async () => {
    let generation = 4
    const run = setup({
      pace: [{ ok: false, waitMs: 5_000 }, { ok: true }],
      onSleep: () => {
        generation = 5
      },
    })

    run.deps.numbers = { get: async () => number({ generation }) }
    expect((await run.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    expect(run.slept).toEqual([5_000])
    expect(run.sent).toEqual([])
  })

  test('an unmarking under way, not yet counted, sends nothing', async () => {
    let targetReads = 0
    let busy: WhatsappNumber['policyBusy'] = []
    const run = setup()

    run.deps.numbers = { get: async () => number({ policyRev: 3, policyBusy: busy }) }
    // The unmarking has started but not ended when the reply reads the chat a last time.
    run.deps.target = async () => {
      if (++targetReads === 2) busy = [{ id: 'u1', at: new Date() }]

      return chat
    }
    expect((await run.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    expect(run.sent).toEqual([])
    const stale = setup({
      number: number({ policyBusy: [{ id: 'old', at: new Date(Date.now() - 120_000) }] }),
    })

    expect((await stale.call('whatsapp_reply', reply)).body.status).toBe('sent')
  })

  test('a reply goes to the chat of this generation, quoting what it answers', async () => {
    const quote = { id: 'WA1', fromMe: false }
    const { call, sent } = setup({ target: { ...chat, quote } })

    expect((await call('whatsapp_reply', { ...reply, inReplyTo: 'm1' })).body).toEqual({
      status: 'sent',
    })
    expect(sent).toEqual([{ account: 'bot', generation: 4, to: chat.chat, text: 'Olá!', quote }])
  })

  test('the pace waits a short while, and past it answers when to try again', async () => {
    const short = setup({ pace: [{ ok: false, waitMs: 12_000 }, { ok: true }] })

    expect((await short.call('whatsapp_reply', reply)).body.status).toBe('sent')
    expect(short.slept).toEqual([12_000])
    const long = setup({ pace: [{ ok: false, waitMs: MAX_REPLY_WAIT_MS + 1 }] })

    expect((await long.call('whatsapp_reply', reply)).body).toMatchObject({
      status: 'rate_limited',
      retryAfterSeconds: 31,
    })
    expect(long.sent).toEqual([])
  })

  test('a number that changed or dropped sends nothing', async () => {
    const changed = setup({ later: number({ generation: 5 }) })

    expect((await changed.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    expect(changed.sent).toEqual([])
    const dropped = setup({ number: number({ state: 'reconnecting' }) })

    expect((await dropped.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    expect(dropped.sent).toEqual([])
  })

  test('a send of unknown outcome is reported so, never retried', async () => {
    const lost = setup({
      send: () => Promise.reject(Object.assign(new Error('timed out'), { code: 'timeout' })),
    })

    expect((await lost.call('whatsapp_reply', reply)).body.status).toBe('delivery_unknown')
    expect(lost.sent).toHaveLength(1)
    const dropped = setup({
      send: () => Promise.reject(Object.assign(new Error('closed'), { code: 'closed' })),
    })

    expect((await dropped.call('whatsapp_reply', reply)).body.status).toBe('delivery_unknown')
    expect(dropped.sent).toHaveLength(1)
    const refused = setup({
      send: () => Promise.reject(Object.assign(new Error('x'), { code: 'not_connected' })),
    })

    expect((await refused.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    const oldBridge = setup({
      send: () => Promise.reject(Object.assign(new Error('x'), { code: 'unknown_method' })),
    })

    expect((await oldBridge.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
  })
})
