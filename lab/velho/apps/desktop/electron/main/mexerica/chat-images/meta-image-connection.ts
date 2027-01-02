import { createHash, randomUUID } from 'node:crypto'

import { record } from '../../../../shared/mexerica/json-shape.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'

import { directImagePrice } from './image-prices.ts'
import { publishedImageOperation } from './image-profile.ts'
import { META_IMAGE_BASE, metaImageSpec } from './meta-image.ts'
import { readImageJson } from './provider-response.ts'

import type { MetaImageConnectionView } from '../../../../shared/mexerica/meta-image-access.ts'
import type { KeyStore } from '../compatible-connection.ts'
import type { DirectImageOffer } from './direct-offers.ts'

type Context = {
  owner: string
  server: string
  teamId: string
  signal: AbortSignal
  guard: () => void
}
type Connection = { apiKey: string; payerLabel: string }
type Stored = { version: 1; revision: string; connection: Connection | null }
type Options = {
  store: Pick<KeyStore, 'get' | 'set'>
  available: () => boolean
  send?: typeof fetch
  changed?: (providerId: string) => void
}
type Target = {
  providerId: string
  item: string
  initialRevision: string
  guard: () => void
  signal: AbortSignal
}

const unavailable = { status: 'unavailable' } as const
const invalid = { status: 'invalid' } as const
const keyPattern = /^LLM_\d{1,24}_[\w.~+/-]{16,480}={0,2}$/u

function connectionFields(value: unknown): Connection | undefined {
  const fields = record(value)
  const apiKey = typeof fields?.apiKey === 'string' ? fields.apiKey.trim() : ''
  const payerLabel = typeof fields?.payerLabel === 'string' ? fields.payerLabel.trim() : ''

  if (
    !keyPattern.test(apiKey) ||
    !payerLabel ||
    payerLabel.length > 100 ||
    /[\p{Cc}\p{Cf}]|LLM_\d+_/u.test(payerLabel) ||
    containsProviderKey(payerLabel, apiKey)
  )
    return

  return { apiKey, payerLabel }
}

function targetFor({ owner, server, teamId, guard, signal }: Context): Target {
  if (!owner || !server || !/^[a-zA-Z0-9_-]{1,160}$/u.test(teamId)) throw new Error('Unavailable')
  guard()
  signal.throwIfAborted()
  const hash = (purpose: string) =>
    createHash('sha256')
      .update(JSON.stringify([purpose, server, owner, teamId]))
      .digest('hex')
  const providerId = hash('meta-images')

  return {
    providerId,
    item: `mexerica.image-studio.meta.${providerId}`,
    initialRevision: hash('meta-images-initial-revision'),
    guard,
    signal,
  }
}

function view({ connection, revision }: Stored): MetaImageConnectionView {
  return connection
    ? { status: 'ready', revision, payerLabel: connection.payerLabel }
    : { status: 'missing', revision }
}

async function checkMetaImageKey(key: string, signal: AbortSignal, send: typeof fetch) {
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(8_000)])
  const get = (headers?: Record<string, string>) =>
    send(`${META_IMAGE_BASE}/models`, {
      method: 'GET',
      headers,
      signal: deadline,
      redirect: 'error',
      cache: 'no-store',
    })
  const authorized = await get({ authorization: `Bearer ${key}` })

  if (!authorized.ok) {
    await authorized.body?.cancel()

    return authorized.status === 401 || authorized.status === 403 ? 'invalid' : 'unavailable'
  }
  const catalog = await readImageJson<{ data?: unknown }>(authorized, 256_000)
  const exact =
    Array.isArray(catalog?.data) &&
    catalog.data.filter((row) => record(row)?.id === metaImageSpec.model).length === 1

  if (!exact) return 'invalid'
  deadline.throwIfAborted()
  const anonymous = await get()

  await anonymous.body?.cancel()
  if (anonymous.status === 401 || anonymous.status === 403) return 'ready'

  return anonymous.ok ? 'invalid' : 'unavailable'
}

export function createMetaImageConnection({ store, available, send = fetch, changed }: Options) {
  let pending: Promise<unknown> = Promise.resolve()

  async function load({ item, initialRevision, guard }: Target): Promise<Stored> {
    const json = await store.get(item)

    guard()
    if (!json) return { version: 1, revision: initialRevision, connection: null }
    const saved = record(JSON.parse(json))
    const connection = saved?.connection === null ? null : connectionFields(saved?.connection)

    if (saved?.version !== 1 || typeof saved.revision !== 'string' || connection === undefined)
      throw new Error('Unavailable')

    return { version: 1, revision: saved.revision, connection }
  }

  async function scoped<T>(context: Context, run: (target: Target) => Promise<T>) {
    if (!available()) return
    try {
      return await run(targetFor(context))
    } catch {
      return
    }
  }

  function update(target: Target, expected: string, connection: Connection | null) {
    const task = pending.then(async (): Promise<MetaImageConnectionView> => {
      const current = await load(target)

      if (current.revision !== expected) return { ...view(current), status: 'outdated' }
      const next: Stored = { version: 1, revision: randomUUID(), connection }

      target.guard()
      target.signal.throwIfAborted()
      await store.set(target.item, JSON.stringify(next))
      changed?.(target.providerId)
      target.guard()

      return view(next)
    })

    pending = task.catch(() => unavailable)

    return task
  }

  return {
    async read(context: Context): Promise<MetaImageConnectionView> {
      return (await scoped(context, async (target) => view(await load(target)))) ?? unavailable
    },
    async connect(context: Context, input: unknown): Promise<MetaImageConnectionView> {
      const fields = record(input)
      const next = connectionFields(input)
      const revision = fields?.revision

      if (typeof revision !== 'string' || fields?.confirmedOwnAccount !== true || !next)
        return invalid

      return (
        (await scoped(context, async (target) => {
          const current = await load(target)

          if (current.revision !== revision) return { ...view(current), status: 'outdated' }
          const status = await checkMetaImageKey(next.apiKey, target.signal, send)

          return status === 'ready' ? update(target, revision, next) : { status, revision }
        })) ?? unavailable
      )
    },
    async revoke(context: Context, input: unknown): Promise<MetaImageConnectionView> {
      const revision = record(input)?.revision

      if (typeof revision !== 'string') return invalid

      return (await scoped(context, (target) => update(target, revision, null))) ?? unavailable
    },
    async offers(context: Context): Promise<DirectImageOffer[]> {
      return (
        (await scoped(context, async (target) => {
          const { connection, revision } = await load(target)

          if (
            !connection ||
            (await checkMetaImageKey(connection.apiKey, target.signal, send)) !== 'ready'
          )
            return []
          const current = await load(target)

          if (current.revision !== revision || target.signal.aborted) return []
          const { model, credential } = metaImageSpec
          const { apiKey: key, payerLabel: name } = connection

          return (['create', 'edit'] as const)
            .filter((operation) => publishedImageOperation('meta', 'images', model, operation))
            .flatMap((operation): DirectImageOffer[] => {
              const quote = directImagePrice('meta', operation)

              return quote
                ? [
                    {
                      providerId: target.providerId,
                      name,
                      key,
                      authorityRevision: revision,
                      access: { provider: 'meta', model, credential, operation },
                      payer: { id: revision, label: name },
                      quote,
                    },
                  ]
                : []
            })
        })) ?? []
      )
    },
  }
}
