import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { nativeOutputGuard } from '../native-output-guard.ts'

import { checkAccount, MetaPdfError, metaPdfError } from './connection.ts'
import { checkedBytes, fileCoverage } from './document.ts'
import { metaPdfModel, metaPdfQuote, metaPdfScope } from './profile.ts'
import { sendMetaPdf } from './wire.ts'

import type { MetaPdfOffer } from '../../../../../shared/mexerica/meta-pdf.ts'
import type { MetaPdfAccount, MetaPdfConnection } from './connection.ts'
import type { MetaPdfFile } from './document.ts'
import type { MetaPdfAccessProof } from './profile.ts'

export type { MetaPdfFile } from './document.ts'
export type { MetaPdfAccessProof } from './profile.ts'

export type MetaPdfContext = MetaPdfAccount &
  Readonly<{
    conversationId: string
    turnId: string
    sessionEpoch: string
    authorize: () => Promise<void>
  }>

type Draft = { file: MetaPdfFile; question: string; capUsdMicros: number }
const ttl = 120_000
const maxPending = 64
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
const turnOf = (context: MetaPdfContext) => ({
  ...metaPdfScope(context),
  conversationId: context.conversationId,
  turnId: context.turnId,
  sessionEpoch: context.sessionEpoch,
})

function admitOffer(
  offer: MetaPdfOffer,
  scope: ReturnType<typeof turnOf>,
  context: MetaPdfContext,
  time: number,
) {
  if (
    !Number.isSafeInteger(time) ||
    offer.expiresAt <= time ||
    !isDeepStrictEqual(scope, turnOf(context))
  )
    throw metaPdfError('consent_required')
}

type MetaPdfServiceOptions = {
  connection: MetaPdfConnection
  access: (
    context: MetaPdfContext,
    connectionRevision: string,
  ) => Promise<MetaPdfAccessProof | null>
  transport: typeof fetch
  now?: () => number
}

function observeBinding(
  connection: MetaPdfConnection,
  access: MetaPdfServiceOptions['access'],
  now: () => number,
) {
  return async (context: MetaPdfContext, capUsdMicros: number) => {
    checkAccount(context)
    if (!context.conversationId || !context.turnId || !context.sessionEpoch)
      throw metaPdfError('unavailable')
    await context.authorize()
    const credential = await connection.credential(context)

    if (!credential) throw metaPdfError('unavailable')
    const { revision: connectionRevision, key, payerLabel } = credential
    const observation = await access(context, connectionRevision).catch(() => null)
    const current = await connection.credential(context)

    if (!isDeepStrictEqual(credential, current)) throw metaPdfError('unavailable')
    const quote = metaPdfQuote({
      observation,
      scope: metaPdfScope(context),
      connectionRevision,
      capUsdMicros,
      now: now(),
    })

    return { key, payerLabel, connectionRevision, quote }
  }
}

export function createMetaPdfService({
  connection,
  access,
  transport,
  now = Date.now,
}: MetaPdfServiceOptions) {
  const binding = observeBinding(connection, access, now)
  const keyless = ({ key: _, ...value }: Awaited<ReturnType<typeof binding>>) => value

  type Admission = {
    scope: ReturnType<typeof turnOf>
    approved: ReturnType<typeof keyless>
    offer: MetaPdfOffer
    file: MetaPdfFile
    digest: string
    capUsdMicros: number
  }
  const pending = new Map<string, Admission>()

  return {
    async available(context: MetaPdfContext, capUsdMicros: number) {
      try {
        const { payerLabel, quote } = await binding(context, capUsdMicros)

        return {
          destination: { provider: 'meta', model: metaPdfModel, payerLabel } as const,
          expiresAt: quote.expiresAt,
        }
      } catch {
        return null
      }
    },
    async preview(context: MetaPdfContext, { file: selected, question, capUsdMicros }: Draft) {
      const scope = turnOf(context)
      const file = { ...selected, range: { ...selected.range } }
      const coverage = fileCoverage(file)

      if (!question.trim() || question.length > 4000 || /[\0\p{Cs}]/u.test(question))
        throw metaPdfError('invalid_media')
      const verified = await binding(context, capUsdMicros)
      const reflectsKey = nativeOutputGuard(verified.key)

      if (reflectsKey(question) || reflectsKey(file.name)) throw metaPdfError('invalid_media')
      const bytes = await checkedBytes(file, context, coverage.pages)
      const impression = digest(bytes)

      bytes.fill(0)
      const approved = keyless(verified)
      const latest = keyless(await binding(context, capUsdMicros))

      if (!isDeepStrictEqual(scope, turnOf(context)) || !isDeepStrictEqual(approved, latest))
        throw metaPdfError('unavailable')
      const time = now()
      const expiresAt = Math.min(time + ttl, verified.quote.expiresAt)

      for (const [id, entry] of pending) if (entry.offer.expiresAt <= time) pending.delete(id)
      if (pending.size >= maxPending || expiresAt <= time) throw metaPdfError('unavailable')
      const approvalId = randomUUID()
      const offer: MetaPdfOffer = {
        approvalId,
        expiresAt,
        file: { id: file.id, name: file.name, bytes: file.size },
        question,
        coverage,
        destination: { provider: 'meta', model: metaPdfModel, payerLabel: verified.payerLabel },
        maxUsdMicros: verified.quote.maxUsdMicros,
      }

      pending.set(approvalId, {
        scope,
        approved,
        offer,
        file,
        digest: impression,
        capUsdMicros,
      })
      setTimeout(() => pending.delete(approvalId), expiresAt - time).unref()

      return structuredClone(offer)
    },
    discard(context: MetaPdfContext, approvalId: string) {
      checkAccount(context)
      if (isDeepStrictEqual(pending.get(approvalId)?.scope, turnOf(context)))
        pending.delete(approvalId)
    },
    async run(
      context: MetaPdfContext,
      approvalId: string,
      confirm: (offer: MetaPdfOffer, signal: AbortSignal) => Promise<unknown>,
    ) {
      const entry = pending.get(approvalId)
      const time = now()

      if (!entry) throw metaPdfError('consent_required')
      admitOffer(entry.offer, entry.scope, context, time)
      pending.delete(approvalId)
      const changed = new AbortController()
      const stopWatching = connection.watch(context, () => changed.abort())
      const signal = AbortSignal.any([
        context.signal,
        changed.signal,
        AbortSignal.timeout(Math.min(ttl, entry.offer.expiresAt - time)),
      ])
      const current = { ...context, signal }
      const recheck = async () => {
        admitOffer(entry.offer, entry.scope, context, now())
        const verified = await binding(current, entry.capUsdMicros)

        admitOffer(entry.offer, entry.scope, context, now())
        if (!isDeepStrictEqual(entry.approved, keyless(verified))) throw metaPdfError('unavailable')
        checkAccount(current)

        return verified.key
      }
      let bytes: Buffer | undefined
      const dispatch = { started: false }

      try {
        await recheck()
        if ((await confirm(structuredClone(entry.offer), signal)) !== true)
          throw metaPdfError('consent_required')
        checkAccount(current)
        bytes = await checkedBytes(entry.file, current, entry.offer.coverage.pages)
        if (digest(bytes) !== entry.digest) throw metaPdfError('invalid_media')
        const key = await recheck()

        entry.file.check()
        checkAccount(current)
        const result = await sendMetaPdf({
          key,
          bytes,
          coverage: entry.offer.coverage,
          question: entry.offer.question,
          signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
          onDispatch: () => {
            dispatch.started = true
          },
          transport,
        })

        await recheck()

        return result
      } catch (error) {
        if (dispatch.started) throw metaPdfError('delivery_unknown')
        if (context.signal.aborted) throw metaPdfError('cancelled')
        if (changed.signal.aborted) throw metaPdfError('unavailable')
        if (error instanceof MetaPdfError) throw error
        throw metaPdfError('failed')
      } finally {
        bytes?.fill(0)
        stopWatching()
      }
    },
  }
}
