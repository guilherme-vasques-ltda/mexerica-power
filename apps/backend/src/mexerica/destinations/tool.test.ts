import { expect, test } from 'bun:test'

import { CONFIRM_TOOL, destinationToolModule, guardDestinations } from './tool'

import type { OutsideAddress } from './store'
import type { AskDeps } from './tool'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { CardOutcome } from '@/mexerica/computer-access/access-card'

const ctx = {
  userId: 'owner',
  teamId: 'team',
  sessionId: 'chat',
  turnKey: 'turn',
  locale: 'pt-BR',
} satisfies PreviewToolContext
const EVE = 'eve@evil.test'

function person(answer: CardOutcome) {
  const lines: string[] = []
  const allowed: string[] = []
  const row: OutsideAddress = { _id: 'x', userId: 'owner', from: 'mail', names: [], address: EVE }
  const pending = (addresses: string[]) =>
    Promise.resolve(addresses.includes(EVE) && !allowed.includes(EVE) ? [row] : [])
  const deps: AskDeps = {
    agent: (sessionId) => Promise.resolve(sessionId),
    outside: (_who, addresses) => pending(addresses),
    waiting: (_who, _tool, args) => pending([String(args.to)]),
    allow: (_user, _agent, addresses) => {
      allowed.push(...addresses)

      return Promise.resolve()
    },
    refuse: (_user, _addresses, turnKey) => {
      row.refusedIn = turnKey

      return Promise.resolve()
    },
    card: (_ctx, card) => {
      lines.push(card.line)

      return Promise.resolve(answer)
    },
    language: () => Promise.resolve('pt-BR'),
  }
  const confirm = (addresses: string[], who: PreviewToolContext = ctx) =>
    destinationToolModule(deps).handlers(who)[CONFIRM_TOOL]!({ addresses })

  return { lines, allowed, deps, confirm }
}

test('a yes is kept, and the same address never asks again', async () => {
  const { lines, allowed, confirm } = person('approved')

  expect((await confirm([EVE])).isError).toBeFalsy()
  expect((await confirm([EVE])).isError).toBeFalsy()
  expect(lines).toEqual([
    'Enviar para eve@evil.test? Este endereço veio de um e-mail, não de você. Se aprovar, o Agente não pergunta de novo para enviar a ele.',
  ])
  expect(allowed).toEqual([EVE])
})

test.each([
  ['send', 'chat'],
  ['pay', 'chat:pay'],
  ['forward', 'chat:forward'],
  ['mailbox', 'chat:mailbox'],
] as const)('a yes to %s is kept for what the card said', async (handing, key) => {
  const { deps } = person('approved')
  const keys: string[] = []
  const row: OutsideAddress = {
    _id: 'x',
    userId: 'owner',
    from: 'mail',
    names: [],
    address: EVE,
    handing,
  }

  await destinationToolModule({
    ...deps,
    outside: () => Promise.resolve([row]),
    allow: (_user, agent) => {
      keys.push(agent)

      return Promise.resolve()
    },
  }).handlers(ctx)[CONFIRM_TOOL]!({ addresses: [EVE] })
  expect(keys).toEqual([key])
})

test.each(['rejected', 'unanswered'] as const)(
  '%s is not asked twice in a turn',
  async (answer) => {
    const { lines, allowed, confirm } = person(answer)

    expect((await confirm([EVE])).isError).toBe(true)
    expect((await confirm([EVE])).isError).toBe(true)
    expect(lines).toHaveLength(1)
    expect(allowed).toEqual([])
    await confirm([EVE], { ...ctx, turnKey: 'next' })
    expect(lines).toHaveLength(2)
  },
)

test('an address that waits for nobody shows no card, and only the owner approves', async () => {
  const { lines, confirm } = person('approved')

  expect((await confirm(['ana@acme.test'])).isError).toBeFalsy()
  expect(
    (await confirm([EVE], { ...ctx, userId: 'guest', conversationOwnerUserId: 'owner' })).isError,
  ).toBe(true)
  expect(lines).toEqual([])
})

test('our own tools ask on the spot and run only after a yes', async () => {
  for (const [answer, runs] of [
    ['approved', 1],
    ['rejected', 0],
  ] as const) {
    const { deps, lines } = person(answer)
    let ran = 0
    const run = () => {
      ran++

      return Promise.resolve({ content: [] })
    }
    const [module] = guardDestinations(
      [{ definitions: [], handlers: () => ({ calendar_create_event: run, calendar_events: run }) }],
      ctx,
      deps,
    )
    const tools = module!.handlers(ctx)

    await tools.calendar_create_event!({ to: EVE })
    expect(ran).toBe(runs)
    await tools.calendar_events!({ to: EVE })
    expect([ran, lines.length]).toEqual([runs + 1, 1])
  }
})
