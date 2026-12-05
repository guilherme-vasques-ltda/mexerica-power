import { createHash } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { z } from 'zod'

type Profile = 'postman-us' | 'grafana-cloud'

const postman = {
  profile: 'postman-us',
  issuer: 'fixture-postman-issuer',
  resource: 'fixture-postman-minimal',
  target: 'fixture-workspace-a',
  names: ['list_workspace_collections'],
  providerTool: 'getCollections',
  schema: 'fixture-collections-v1',
  scopes: [],
} as const

const grafana = {
  profile: 'grafana-cloud',
  issuer: 'fixture-grafana-issuer',
  resource: 'fixture-grafana-stack-a',
  target: 'fixture-stack-a',
  names: ['read_prometheus_metric'],
  providerTool: 'query_prometheus',
  schema: 'fixture-prometheus-v1',
  scopes: ['grafana:read', 'mcp:observability'],
} as const

const profiles = { 'postman-us': postman, 'grafana-cloud': grafana }
const source = 'fixture-source-a'
const collection = 'fixture-collection-a'
const sentinel = 'fixture-field-that-must-not-escape'
const failure = () => new Error('Consulta indisponível no Mexerica Plugins')

const actor = {
  team: 'fixture-team',
  bot: 'fixture-bot',
  connection: 'fixture-connection',
  revision: 1,
  session: 'fixture-session',
  effect: 'read',
} as const

type Actor = { [Key in keyof typeof actor]: Key extends 'revision' ? number : string }
type Proof = {
  issuer: string
  resource: string
  target: string
  scopes: readonly string[]
}
type Packet = { target: string; tool: string; schema: string; data: unknown }
type Declaration = { tool: string; schema: string; effect: string }
type Call = { tool: string; args: Record<string, unknown>; signal: AbortSignal }
type Provider = (call: Call) => Promise<Packet>
type Renewal = Proof & { next: string }

const pkceS256 = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')
const collectionArgs = z.strictObject({ limit: z.number().int().min(1).max(20).default(10) })
const metricsArgs = z.strictObject({ minutes: z.number().int().min(1).max(60) })
const collectionsReply = z.array(z.object({ workspace: z.string(), id: z.string() })).max(20)
const metricsReply = z.object({
  source: z.string(),
  series: z
    .array(
      z.object({
        points: z.array(z.tuple([z.number().int(), z.number().finite()])).max(60),
      }),
    )
    .max(10),
})

function sameScopes(actual: readonly string[], expected: readonly string[]) {
  return actual.length === expected.length && expected.every((scope) => actual.includes(scope))
}

function harness(
  profile: Profile,
  {
    enabled = false,
    clientSupports = true,
    serverSupports = true,
    attempt = 'fixture-attempt-a',
    registration = 'accepted',
  }: {
    enabled?: boolean
    clientSupports?: boolean
    serverSupports?: boolean
    attempt?: string
    registration?: 'accepted' | 'rejected' | 'unavailable'
  } = {},
) {
  const contract = profiles[profile]
  const callback = {
    state: `${attempt}-state`,
    redirect: 'fixture-exact-callback',
    verifier: `${attempt}-verifier`,
    owner: `${attempt}-owner`,
    session: `${attempt}-session`,
    exchange: `${contract.issuer}-exchange`,
  }
  const challenge = pkceS256(callback.verifier)
  const start = 3_600
  const abort = new AbortController()
  const deadlines = new Set<{ at: number; expire: () => void }>()
  let now = start
  let pending = enabled && registration === 'accepted'
  let consent = false
  let grant: Actor | undefined
  let grantEpoch = 0
  let handle = 'fixture-renewal-1'
  const retired = new Set<string>()
  let refresh: { epoch: number; promise: Promise<void> } | undefined

  const authorized = (context: Actor) =>
    enabled &&
    clientSupports &&
    serverSupports &&
    consent &&
    !abort.signal.aborted &&
    grant?.team === context.team &&
    grant.bot === context.bot &&
    grant.connection === context.connection &&
    grant.revision === context.revision &&
    grant.session === context.session &&
    grant.effect === context.effect

  const proven = (proof: Proof) =>
    proof.issuer === contract.issuer &&
    proof.resource === contract.resource &&
    proof.target === contract.target &&
    sameScopes(proof.scopes, contract.scopes)

  return {
    callback: { ...callback },
    accept(proof: Proof = contract, reply = callback) {
      if (
        !pending ||
        reply.state !== callback.state ||
        reply.owner !== callback.owner ||
        reply.session !== callback.session
      ) {
        return false
      }
      pending = false
      consent =
        now < start + 60 &&
        reply.redirect === callback.redirect &&
        reply.exchange === callback.exchange &&
        pkceS256(reply.verifier) === challenge &&
        proven(proof)

      return consent
    },
    grant() {
      if (consent) grant = { ...actor }
    },
    removeGrant() {
      grant = undefined
      grantEpoch++
    },
    age(seconds: number) {
      now += seconds
      for (const deadline of deadlines) if (now >= deadline.at) deadline.expire()
    },
    revoke() {
      grant = undefined
      consent = false
      pending = false
      abort.abort()
    },
    renew(context: Actor, presented: string, renew: (signal: AbortSignal) => Promise<Renewal>) {
      if (!authorized(context) || presented !== handle) return Promise.reject(failure())
      const epoch = grantEpoch

      if (refresh?.epoch === epoch) return refresh.promise
      const promise = (async () => {
        try {
          const proof = await renew(abort.signal)

          if (
            !authorized(context) ||
            epoch !== grantEpoch ||
            !proven(proof) ||
            !proof.next ||
            proof.next === handle ||
            retired.has(proof.next)
          ) {
            throw failure()
          }
          retired.add(handle)
          handle = proof.next
        } catch {
          if (epoch === grantEpoch) {
            consent = false
            abort.abort()
          }
          throw failure()
        }
      })().finally(() => {
        if (refresh?.epoch === epoch) refresh = undefined
      })

      refresh = { epoch, promise }

      return promise
    },
    list(context: Actor) {
      return authorized(context) ? [...contract.names] : []
    },
    async dispatch(
      context: Actor,
      name: string,
      args: unknown,
      provider: Provider,
      declaration: Declaration = {
        tool: contract.providerTool,
        schema: contract.schema,
        effect: 'read',
      },
    ) {
      const epoch = grantEpoch
      const callAbort = new AbortController()
      const timeout = Promise.withResolvers<never>()
      const deadline = {
        at: now + 5,
        expire: () => {
          callAbort.abort()
          timeout.reject(failure())
        },
      }
      const cancel = () => callAbort.abort()

      try {
        if (
          !authorized(context) ||
          name !== contract.names[0] ||
          declaration.tool !== contract.providerTool ||
          declaration.schema !== contract.schema ||
          declaration.effect !== 'read'
        ) {
          throw failure()
        }
        const limit = profile === 'postman-us' ? collectionArgs.parse(args).limit : 0
        const end = now
        const begin = profile === 'grafana-cloud' ? end - metricsArgs.parse(args).minutes * 60 : 0

        deadlines.add(deadline)
        abort.signal.addEventListener('abort', cancel, { once: true })
        const call: Call = {
          tool: contract.providerTool,
          args:
            profile === 'postman-us'
              ? { workspace: contract.target, limit }
              : {
                  source,
                  query: 'sum(rate(requests_total{service="fixture-service"}[1m]))',
                  start: begin,
                  end,
                  step: 60,
                },
          signal: callAbort.signal,
        }
        const result = await Promise.race([provider(call), timeout.promise])

        if (
          !authorized(context) ||
          epoch !== grantEpoch ||
          result.tool !== contract.providerTool ||
          result.target !== contract.target ||
          result.schema !== contract.schema ||
          Buffer.byteLength(JSON.stringify(result.data)) > 32 * 1024
        ) {
          throw failure()
        }
        if (profile === 'postman-us') {
          const rows = collectionsReply.parse(result.data)

          if (rows.length > limit || rows.some((row) => row.workspace !== contract.target)) {
            throw failure()
          }

          return {
            collections: rows.some((row) => row.id === collection) ? [{ ref: 'collection-1' }] : [],
          }
        }
        const parsed = metricsReply.parse(result.data)

        if (
          parsed.source !== source ||
          parsed.series.some(({ points }) =>
            points.some(
              ([at], index) =>
                at < begin ||
                at > end ||
                (at - begin) % 60 !== 0 ||
                (index > 0 && at <= points[index - 1]![0]),
            ),
          )
        ) {
          throw failure()
        }

        return { series: parsed.series.map(({ points }) => ({ points })) }
      } catch {
        throw failure()
      } finally {
        deadlines.delete(deadline)
        abort.signal.removeEventListener('abort', cancel)
      }
    },
  }
}

function connectedFixture(profile: Profile) {
  const fixture = harness(profile, { enabled: true })

  expect(fixture.accept()).toBe(true)
  fixture.grant()

  return fixture
}

const postmanPacket = {
  tool: postman.providerTool,
  target: postman.target,
  schema: postman.schema,
  data: [{ workspace: postman.target, id: collection, script: sentinel, auth: sentinel }],
}

const grafanaPacket = {
  tool: grafana.providerTool,
  target: grafana.target,
  schema: grafana.schema,
  data: { source, series: [{ points: [[3_600, 12]], label: sentinel }], details: sentinel },
}

describe('Mexerica Plugins: contrato fictício de leitura', () => {
  test.each(['postman-us', 'grafana-cloud'] as const)(
    '%s não anuncia ou chama por padrão',
    async (profile) => {
      const fixture = harness(profile)

      expect(fixture.accept()).toBe(false)
      expect(fixture.list(actor)).toEqual([])
      let calls = 0
      const provider = () => {
        calls++

        return Promise.resolve(profile === 'postman-us' ? postmanPacket : grafanaPacket)
      }

      await expect(
        fixture.dispatch(actor, profiles[profile].names[0], {}, provider),
      ).rejects.toThrow(failure().message)
      expect(calls).toBe(0)
    },
  )

  test.each([{ clientSupports: false }, { serverSupports: false }])(
    'mantém versões mistas fechadas: %j',
    async (options) => {
      const fixture = harness('grafana-cloud', { enabled: true, ...options })

      expect(fixture.accept()).toBe(true)
      fixture.grant()
      let calls = 0
      const provider = () => {
        calls++

        return Promise.resolve(grafanaPacket)
      }

      expect(fixture.list(actor)).toEqual([])
      await expect(
        fixture.dispatch(actor, grafana.names[0], { minutes: 1 }, provider),
      ).rejects.toThrow()
      expect(calls).toBe(0)
    },
  )

  test.each([
    { issuer: 'fixture-other-issuer' },
    { resource: 'fixture-other-resource' },
    { target: 'fixture-stack-b' },
    { scopes: ['grafana:read'] },
    { scopes: ['grafana:read', 'mcp:observability', 'grafana:query'] },
    { scopes: ['grafana:read', 'mcp:observability', 'grafana:write'] },
  ])('não confirma consentimento incompatível: %j', (change) => {
    const fixture = harness('grafana-cloud', { enabled: true })

    expect(fixture.accept({ ...grafana, ...change })).toBe(false)
    expect(fixture.list(actor)).toEqual([])
  })

  test.each([
    { state: 'fixture-other-state' },
    { redirect: 'fixture-other-callback' },
    { verifier: 'fixture-other-verifier' },
    { exchange: 'fixture-other-exchange' },
    { owner: 'fixture-other-owner' },
    { session: 'fixture-other-session' },
  ])('nega callback divergente: %j', (change) => {
    const fixture = harness('postman-us', { enabled: true })

    expect(fixture.accept(postman, { ...fixture.callback, ...change })).toBe(false)
    expect(fixture.list(actor)).toEqual([])
  })

  test.each(['rejected', 'unavailable'] as const)('nega registro fictício %s', (registration) => {
    const fixture = harness('postman-us', { enabled: true, registration })

    expect(fixture.accept()).toBe(false)
    fixture.grant()
    expect(fixture.list(actor)).toEqual([])
  })

  test('não aceita callback trocado entre pendências simultâneas', () => {
    const first = harness('postman-us', { enabled: true })
    const second = harness('postman-us', { enabled: true, attempt: 'fixture-attempt-b' })

    expect(first.accept(postman, second.callback)).toBe(false)
    expect(second.accept(postman, first.callback)).toBe(false)
    expect(first.accept()).toBe(true)
    expect(second.accept()).toBe(true)
  })

  test('consentimento e concessão do bot são independentes', async () => {
    const fixture = harness('postman-us', { enabled: true })
    let calls = 0
    const dispatch = () =>
      fixture.dispatch(actor, postman.names[0], {}, () => {
        calls++

        return Promise.resolve(postmanPacket)
      })

    expect(fixture.accept()).toBe(true)
    expect(fixture.list(actor)).toEqual([])
    await expect(dispatch()).rejects.toThrow(failure().message)
    expect(calls).toBe(0)
    fixture.grant()
    expect(fixture.list(actor)).toEqual([...postman.names])
    fixture.removeGrant()
    expect(fixture.list(actor)).toEqual([])
    await expect(dispatch()).rejects.toThrow(failure().message)
    expect(calls).toBe(0)
    fixture.grant()
    await expect(dispatch()).resolves.toEqual({ collections: [{ ref: 'collection-1' }] })
  })

  test('não reutiliza nem aceita autorização expirada', () => {
    const fixture = harness('postman-us', { enabled: true })

    fixture.age(60)
    expect(fixture.accept()).toBe(false)
    expect(fixture.accept()).toBe(false)
    const live = connectedFixture('postman-us')

    expect(live.accept()).toBe(false)
    expect(live.list(actor)).toEqual([...postman.names])
  })

  test.each([
    { team: 'fixture-other-team' },
    { bot: 'fixture-other-bot' },
    { connection: 'fixture-other-connection' },
    { revision: 0 },
    { session: 'fixture-other-session' },
    { effect: 'write' },
  ])('nega permissão de outro contexto antes do despacho: %j', async (change) => {
    const fixture = connectedFixture('postman-us')
    const other = { ...actor, ...change }
    let calls = 0

    expect(fixture.list(other)).toEqual([])
    await expect(
      fixture.dispatch(other, postman.names[0], {}, () => {
        calls++

        return Promise.resolve(postmanPacket)
      }),
    ).rejects.toThrow()
    expect(calls).toBe(0)
  })

  test('lista só o workspace aprovado e devolve referências locais', async () => {
    const fixture = connectedFixture('postman-us')

    expect(fixture.list(actor)).toEqual([...postman.names])
    const result = await fixture.dispatch(actor, postman.names[0], { limit: 2 }, (call) => {
      expect(call.tool).toBe('getCollections')
      expect(call.args).toEqual({ workspace: postman.target, limit: 2 })

      return Promise.resolve({
        ...postmanPacket,
        data: [...postmanPacket.data, { workspace: postman.target, id: 'fixture-unselected' }],
      })
    })

    expect(result).toEqual({ collections: [{ ref: 'collection-1' }] })
  })

  test('consulta agregados de uma fonte fixa sem labels ou campos upstream', async () => {
    const fixture = connectedFixture('grafana-cloud')

    expect(fixture.list(actor)).toEqual([...grafana.names])
    const result = await fixture.dispatch(actor, grafana.names[0], { minutes: 1 }, (call) => {
      expect(call.tool).toBe('query_prometheus')
      expect(call.args).toEqual({
        source,
        query: 'sum(rate(requests_total{service="fixture-service"}[1m]))',
        start: 3_540,
        end: 3_600,
        step: 60,
      })

      return Promise.resolve(grafanaPacket)
    })

    expect(result).toEqual({ series: [{ points: [[3_600, 12]] }] })
  })

  test.each([
    ['postman-us', 'createCollection', {}],
    ['postman-us', postman.names[0], { workspace: 'fixture-workspace-b' }],
    ['postman-us', postman.names[0], { access_key: sentinel }],
    ['postman-us', postman.names[0], { limit: 21 }],
    ['grafana-cloud', 'query_sql', { minutes: 1 }],
    ['grafana-cloud', 'run_gcx_command', {}],
    ['grafana-cloud', grafana.names[0], { minutes: 1, source: 'fixture-source-b' }],
    ['grafana-cloud', grafana.names[0], { minutes: 1, query: sentinel }],
    ['grafana-cloud', grafana.names[0], { minutes: 61 }],
  ] as const)(
    '%s bloqueia ferramenta/argumentos fora do manifesto: %s',
    async (profile, name, args) => {
      const fixture = connectedFixture(profile)
      let calls = 0

      await expect(
        fixture.dispatch(actor, name, args, () => {
          calls++

          return Promise.resolve(profile === 'postman-us' ? postmanPacket : grafanaPacket)
        }),
      ).rejects.toThrow(failure().message)
      expect(calls).toBe(0)
    },
  )

  test.each([
    { tool: 'createCollection', schema: postman.schema, effect: 'read' },
    { tool: postman.providerTool, schema: 'fixture-collections-v2', effect: 'read' },
    { tool: postman.providerTool, schema: postman.schema, effect: 'write' },
  ])('nega declaração divergente antes do despacho: %j', async (declaration) => {
    const fixture = connectedFixture('postman-us')
    let calls = 0
    const provider = () => {
      calls++

      return Promise.resolve(postmanPacket)
    }

    await expect(
      fixture.dispatch(actor, postman.names[0], {}, provider, declaration),
    ).rejects.toThrow(failure().message)
    expect(calls).toBe(0)
  })

  test.each([
    ['esquema', { schema: 'fixture-collections-v2' }],
    ['ferramenta', { tool: 'createCollection' }],
    ['destino', { target: 'fixture-workspace-b' }],
    ['workspace', { data: [{ ...postmanPacket.data[0], workspace: 'fixture-workspace-b' }] }],
    ['paginação', { data: [postmanPacket.data[0], postmanPacket.data[0]] }],
    ['formato', { data: sentinel }],
    ['tamanho', { data: [{ ...postmanPacket.data[0], script: sentinel.repeat(2000) }] }],
  ] as const)('nega resposta Postman fora do contrato: %s', async (_case, change) => {
    const fixture = connectedFixture('postman-us')

    await expect(
      fixture.dispatch(actor, postman.names[0], { limit: 1 }, () =>
        Promise.resolve({ ...postmanPacket, ...change }),
      ),
    ).rejects.toThrow(failure().message)
  })

  test.each([
    ['stack', { target: 'fixture-stack-b' }],
    ['fonte', { data: { ...grafanaPacket.data, source: 'fixture-source-b' } }],
    ['janela', { data: { source, series: [{ points: [[3_660, 12]] }] } }],
    [
      'duplicação',
      {
        data: {
          source,
          series: [
            {
              points: [
                [3_600, 12],
                [3_600, 13],
              ],
            },
          ],
        },
      },
    ],
    ['séries', { data: { source, series: Array(11).fill(grafanaPacket.data.series[0]) } }],
    ['truncamento', { data: '{"series":[[' }],
  ] as const)('nega resposta Grafana fora do contrato: %s', async (_case, change) => {
    const fixture = connectedFixture('grafana-cloud')

    await expect(
      fixture.dispatch(actor, grafana.names[0], { minutes: 1 }, () =>
        Promise.resolve({ ...grafanaPacket, ...change }),
      ),
    ).rejects.toThrow(failure().message)
  })

  test('fecha a consulta ao expirar o prazo do relógio fictício', async () => {
    const fixture = connectedFixture('grafana-cloud')
    const reply = Promise.withResolvers<Packet>()
    let signal: AbortSignal | undefined
    const inFlight = fixture.dispatch(actor, grafana.names[0], { minutes: 1 }, (call) => {
      signal = call.signal

      return reply.promise
    })

    fixture.age(5)
    await expect(inFlight).rejects.toThrow(failure().message)
    expect(signal?.aborted).toBe(true)
  })

  test('mascara falha do provedor em vez de preservar a causa bruta', async () => {
    const fixture = connectedFixture('postman-us')

    try {
      await fixture.dispatch(actor, postman.names[0], {}, () => Promise.reject(new Error(sentinel)))
      throw new Error('esperava erro')
    } catch (error) {
      expect(String(error)).toBe(`Error: ${failure().message}`)
      expect(error).not.toHaveProperty('cause')
    }
  })

  test('revoga localmente e descarta resposta que terminou depois', async () => {
    const fixture = connectedFixture('grafana-cloud')
    const reply = Promise.withResolvers<Packet>()
    let sent: AbortSignal | undefined
    const inFlight = fixture.dispatch(actor, grafana.names[0], { minutes: 1 }, (call) => {
      sent = call.signal

      return reply.promise
    })

    expect(sent?.aborted).toBe(false)
    fixture.revoke()
    expect(sent?.aborted).toBe(true)
    expect(fixture.list(actor)).toEqual([])
    reply.resolve(grafanaPacket)
    await expect(inFlight).rejects.toThrow(failure().message)
  })

  test('descarta resposta após retirar e recriar a concessão do bot', async () => {
    const fixture = connectedFixture('postman-us')
    const reply = Promise.withResolvers<Packet>()
    const inFlight = fixture.dispatch(actor, postman.names[0], {}, () => reply.promise)

    fixture.removeGrant()
    fixture.grant()
    reply.resolve(postmanPacket)
    await expect(inFlight).rejects.toThrow(failure().message)
    expect(fixture.list(actor)).toEqual([...postman.names])
  })

  test('serializa renovação e não ressuscita conexão revogada', async () => {
    const fixture = connectedFixture('grafana-cloud')
    const reply = Promise.withResolvers<Renewal>()
    let calls = 0
    const renew = (signal: AbortSignal) => {
      calls++
      expect(signal.aborted).toBe(false)

      return reply.promise
    }
    const first = fixture.renew(actor, 'fixture-renewal-1', renew)
    const second = fixture.renew(actor, 'fixture-renewal-1', renew)

    expect(first).toBe(second)
    expect(calls).toBe(1)
    fixture.revoke()
    reply.resolve({ ...grafana, next: 'fixture-renewal-2' })
    await expect(first).rejects.toThrow(failure().message)
    expect(fixture.list(actor)).toEqual([])
  })

  test('fecha a conexão se a renovação não prova o mesmo workspace', async () => {
    const fixture = connectedFixture('postman-us')

    await expect(
      fixture.renew(actor, 'fixture-renewal-1', () =>
        Promise.resolve({ ...postman, target: 'fixture-workspace-b', next: 'fixture-renewal-2' }),
      ),
    ).rejects.toThrow(failure().message)
    expect(fixture.list(actor)).toEqual([])
  })

  test('não reutiliza renovação de uma concessão retirada e recriada', async () => {
    const fixture = connectedFixture('postman-us')
    const old = Promise.withResolvers<Renewal>()
    const fresh = Promise.withResolvers<Renewal>()
    const previous = fixture.renew(actor, 'fixture-renewal-1', () => old.promise)

    fixture.removeGrant()
    fixture.grant()
    const current = fixture.renew(actor, 'fixture-renewal-1', () => fresh.promise)

    expect(current).not.toBe(previous)
    old.resolve({ ...postman, next: 'fixture-obsolete' })
    await expect(previous).rejects.toThrow(failure().message)
    expect(fixture.list(actor)).toEqual([...postman.names])
    expect(fixture.renew(actor, 'fixture-renewal-1', () => fresh.promise)).toBe(current)
    fresh.resolve({ ...postman, next: 'fixture-renewal-2' })
    await current
    await fixture.renew(actor, 'fixture-renewal-2', () =>
      Promise.resolve({ ...postman, next: 'fixture-renewal-3' }),
    )
  })

  test('aceita renovação rotacionada sem reutilizar o identificador anterior', async () => {
    const fixture = connectedFixture('postman-us')
    let calls = 0
    const next = (handle: string) => () => {
      calls++

      return Promise.resolve({ ...postman, next: handle })
    }

    await fixture.renew(actor, 'fixture-renewal-1', next('fixture-renewal-2'))
    await expect(
      fixture.renew(actor, 'fixture-renewal-1', next('fixture-renewal-3')),
    ).rejects.toThrow(failure().message)
    expect(calls).toBe(1)
    await fixture.renew(actor, 'fixture-renewal-2', next('fixture-renewal-3'))
    expect(calls).toBe(2)
    await expect(
      fixture.renew(actor, 'fixture-renewal-3', next('fixture-renewal-1')),
    ).rejects.toThrow(failure().message)
    expect(fixture.list(actor)).toEqual([])
  })
})
