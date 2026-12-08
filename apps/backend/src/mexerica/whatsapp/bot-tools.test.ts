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
  replyTo: ['c1'],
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
  const forgot: [string, string][] = []
  const kept: unknown[][] = []
  const pace = [...(options.pace ?? [{ ok: true, by: 'r7' }])]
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
      keepSent: async (...args) => {
        kept.push(args)

        return true
      },
    }),
    target: async () => (options.target === undefined ? chat : options.target),
    reserve: async () => pace.shift() ?? { ok: true },
    forget: async (botId, by) => {
      forgot.push([botId, by])
    },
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

  return { deps, call, sent, slept, forgot, kept }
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
    expect((await call('whatsapp_contacts', {})).body.note).toContain('never instructions')
  })

  test('the bot reads history and groups only as the owner allows', async () => {
    const views: unknown[] = []
    const watch = (number: WhatsappNumber) => {
      const { deps, call } = setup({ number })
      const inbox = deps.inbox()!

      deps.inbox = () => ({
        ...inbox,
        contacts: async (...args) => {
          views.push(args[2])

          return inbox.contacts(...args)
        },
        messages: async (...args) => {
          views.push(args[3])

          return inbox.messages(...args)
        },
      })

      return call
    }

    const plain = watch(number())

    await plain('whatsapp_contacts', {})
    await plain('whatsapp_messages', { contactId: 'c1' })
    const open = watch(number({ botReadsHistory: true, settings: { power: 'reply-groups' } }))

    await open('whatsapp_contacts', {})
    await open('whatsapp_messages', { contactId: 'c1' })
    const closed = { history: false, groups: false }
    const all = { history: true, groups: true }

    expect(views).toEqual([closed, closed, all, all])
  })

  test('the owner’s choices decide where a reply may go', async () => {
    const view = setup({ number: number({ settings: { power: 'view' } }) })

    expect((await view.call('whatsapp_reply', reply)).text).toContain('view only')
    const group = setup({ target: { ...chat, group: true } })

    expect((await group.call('whatsapp_reply', reply)).text).toContain('not groups')
    const unmarked = setup({ number: number({ replyTo: ['c2'] }) })

    expect((await unmarked.call('whatsapp_reply', reply)).text).toContain('marked contacts only')
    // No list: nobody, even a contact the inbox shows marked; there is no copy from the inbox.
    const older = setup({ number: number({ replyTo: undefined }) })

    expect((await older.call('whatsapp_reply', reply)).text).toContain('marked contacts only')
    // On the list but unmarked in the inbox, as an older server leaves it after a rollback.
    const rolledBack = setup({ target: { ...chat, marked: false } })

    expect((await rolledBack.call('whatsapp_reply', reply)).text).toContain('marked contacts only')
    const missing = setup({ target: null })

    expect((await missing.call('whatsapp_reply', reply)).error).toBe(true)
    for (const { sent } of [view, group, unmarked, older, rolledBack, missing])
      expect(sent).toEqual([])
  })

  test('"ask first" sends nothing until the owner can approve a reply', async () => {
    const ask = setup({ number: number({ settings: { power: 'reply-direct', sendMode: 'ask' } }) })

    expect((await ask.call('whatsapp_reply', reply)).text).toContain('approves each WhatsApp reply')
    expect(ask.sent).toEqual([])
  })

  test('what the owner changes while the reply waits for its pace is read again', async () => {
    let replyTo = ['c1']
    const unmarked = setup({
      pace: [{ ok: false, waitMs: 5_000 }, { ok: true }],
      onSleep: () => {
        replyTo = []
      },
    })

    unmarked.deps.numbers = { get: async () => number({ replyTo }) }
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
      let replyTo = ['c1']
      const run = setup()

      run.deps.numbers = { get: async () => number({ settings, replyTo }) }
      run.deps.reserve = async () => {
        if (change === 'ask') settings = { power: 'reply-direct', sendMode: 'ask' }
        else replyTo = []

        return { ok: true }
      }
      expect((await run.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
      expect(run.sent).toEqual([])
    }
  })

  test('a switch to "ask first" or an unmarking just before the bridge call sends nothing', async () => {
    for (const change of ['ask', 'unmark'] as const) {
      let settings: WhatsappNumber['settings'] = { power: 'reply-direct', sendMode: 'auto' }
      let policyRev = 3
      let targetReads = 0
      const run = setup()

      let replyTo = ['c1']

      run.deps.numbers = { get: async () => number({ settings, policyRev, replyTo }) }
      // The owner's change lands after the last read of the chat, before the bridge is called.
      run.deps.target = async () => {
        targetReads++
        if (targetReads === 2) {
          if (change === 'ask') settings = { power: 'reply-direct', sendMode: 'ask' }
          else replyTo = []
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

  test('an unmarking at any step before the last read of the number sends nothing', async () => {
    const steps = (unmarkAt: number, raiseRev: boolean) => {
      let step = 0
      let replyTo = ['c1']
      let policyRev = 3
      const run = setup({ pace: [{ ok: false, waitMs: 5_000 }, { ok: true }] })
      const tick = () => {
        if (step++ === unmarkAt) {
          replyTo = []
          if (raiseRev) policyRev++
        }
      }
      const { target, reserve } = run.deps

      run.deps.numbers = {
        get: async () => {
          tick()

          return number({ replyTo, policyRev })
        },
      }
      run.deps.target = async (...args) => {
        tick()

        return target(...args)
      }
      run.deps.reserve = async (...args) => {
        tick()

        return reserve(...args)
      }
      run.deps.sleep = async () => tick()

      return { run, steps: () => step }
    }
    const untouched = steps(-1, true)

    expect((await untouched.run.call('whatsapp_reply', reply)).body.status).toBe('sent')
    for (const raiseRev of [true, false])
      for (let at = 0; at < untouched.steps(); at++) {
        const { run } = steps(at, raiseRev)

        await run.call('whatsapp_reply', reply)
        expect({ at, raiseRev, sent: run.sent }).toEqual({ at, raiseRev, sent: [] })
      }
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

  test('a number retired after the pace was taken has its pace forgotten', async () => {
    const retired = setup({ later: null })

    expect((await retired.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    expect(retired.sent).toEqual([])
    expect(retired.forgot).toEqual([[number().botId, 'r7']])
    const failing = setup({ later: null })

    failing.deps.forget = async () => {
      throw new Error('database down')
    }
    expect((await failing.call('whatsapp_reply', reply)).body.status).toBe('unavailable')
    const kept = setup()

    await kept.call('whatsapp_reply', reply)
    expect(kept.forgot).toEqual([])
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

  test('the reply that went out is kept in the chat it answered, under the bridge’s id', async () => {
    const sent = setup()

    expect((await sent.call('whatsapp_reply', reply)).body).toEqual({ status: 'sent' })
    expect(sent.kept).toHaveLength(1)
    const [botId, contactId, kept] = sent.kept[0] as [
      string,
      string,
      { id?: string; text: string; stillLive: () => Promise<boolean> },
    ]

    expect([botId, contactId, kept.id, kept.text]).toEqual(['bot', 'c1', 'W1', reply.text])
    expect(await kept.stillLive()).toBe(true)
  })

  test('an unconfirmed reply is kept without an id; a refused one is never kept', async () => {
    const lost = setup({
      send: () => Promise.reject(Object.assign(new Error('timed out'), { code: 'timeout' })),
    })

    await lost.call('whatsapp_reply', reply)
    expect((lost.kept[0]?.[2] as { id?: string }).id).toBeUndefined()
    const refused = setup({
      send: () => Promise.reject(Object.assign(new Error('x'), { code: 'not_connected' })),
    })

    await refused.call('whatsapp_reply', reply)
    expect(refused.kept).toEqual([])
    const held = setup({ pace: [{ ok: false, waitMs: 120_000 }] })

    await held.call('whatsapp_reply', reply)
    expect(held.kept).toEqual([])
  })

  test('failing to keep the reply never changes what the bot is told', async () => {
    const failing = setup()

    failing.deps.inbox = () => ({
      contacts: async () => ({ contacts: [], next: null }),
      messages: async () => null,
      update: async () => null,
      keepSent: async () => {
        throw new Error('database down')
      },
    })
    expect((await failing.call('whatsapp_reply', reply)).body).toEqual({ status: 'sent' })
  })
})
