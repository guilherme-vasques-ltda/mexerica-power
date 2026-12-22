// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A connection owner, a Bot and a fake service for the send-without-the-card tests (MEP-1421).
import { randomUUID } from 'node:crypto'

import { proposeInTurn } from './auto-dispatch'
import { missing, providers } from './contract'
import { perform } from './routes'
import { mongoStore } from './store'

import type { Adapter, Provider, Remote } from './adapter'
import type { Audience, Snapshot } from './contract'
import type { Services } from './service'
import type { TurnRecord, TurnRecords } from './turn-record'

export const person = { turnOrigin: 'user' as const, turnHuman: true }
export const rule = { maxSteps: 2, maxPerDay: 2, spendLimit: 10 }
/** A synthetic runtime whose turn record is full and shows only the plan's own tools. */
export const recorded = (
  record: TurnRecord | undefined,
  runtimes: readonly string[] = ['synthetic'],
): TurnRecords => ({
  runtimes,
  read: async () => record,
})
export const proven = recorded({
  runtime: 'synthetic',
  complete: true,
  closed: true,
  tools: ['plugin_destinations', 'plugin_propose'],
})

export function harness(teamId: string) {
  const owner = { userId: randomUUID(), teamId }
  const who: Audience = { ...owner, botId: 'bento', sessionId: 'chat' }
  const launches: string[] = []
  const stops: string[] = []
  const spent = { value: 1 as number | undefined }
  const service = {
    status: async (remote: Remote): Promise<Remote> => ({ ...remote, status: 'running' }),
  }
  const adapter: Adapter = {
    validate() {},
    verify: async () => 'Verified',
    async launch(_, __, text, id) {
      launches.push(text)

      return { id, status: 'running' }
    },
    status: async (_, __, remote) => service.status(remote),
    spend: async () => spent.value,
    async stop(_, __, remote) {
      stops.push(remote.id)

      return { ...remote, status: 'stopped' }
    },
  }
  const deps: Services = {
    store: mongoStore,
    adapters: Object.fromEntries(providers.map((p) => [p, adapter])) as Record<Provider, Adapter>,
    available: () => [...providers],
    identify: async (scope, id) => {
      if (!['bento', 'chat'].includes(id) || scope.userId !== owner.userId) throw missing()

      return who
    },
    notify: async () => {},
    audience: async () => 'owner',
  }
  let supported = false
  const user = (op: unknown) => {
    if ((op as { kind?: string })?.kind === 'autoDispatch') supported = true

    return perform(deps, owner, op, undefined, async (_, bot) => supported && bot === who.botId)
  }
  const connect = async (provider: Provider, extra: object = {}) => {
    const name = `Checkout-${randomUUID().slice(0, 8)}`
    const target = { provider, project: 'test', ...extra }
    const view = await user({
      kind: 'connect',
      name,
      target,
      token: 'fake',
      grants: { bento: 'approve' },
    })

    return view.destinations.find((d) => d.name === name)!
  }
  const ask = (
    project: string,
    destinations: string[],
    facts: object = person,
    onlyReads = async () => false,
    records = proven,
  ) =>
    proposeInTurn(
      deps,
      who,
      {
        project,
        steps: destinations.map((destination) => ({ destination, prompt: 'Fix', result: false })),
      },
      undefined,
      facts,
      { held: async () => false, onlyReads, records },
    )
  const plan = async (id: string) => (await user({ kind: 'list' })).plans.find((p) => p.id === id)

  return { owner, who, deps, user, connect, ask, plan, launches, stops, spent, service, adapter }
}
