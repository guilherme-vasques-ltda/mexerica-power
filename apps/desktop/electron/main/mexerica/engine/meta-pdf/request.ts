import { createHash, randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { PDFDocument } from 'pdf-lib'

import { metaPdfLimits } from '../../../../../shared/mexerica/meta-pdf.ts'
import { nativeOutputGuard } from '../native-output-guard.ts'
import { readBytes, responsesAttachmentLimits } from '../responses-attachment-bytes.ts'

import { checkAccount, MetaPdfError, metaPdfError } from './connection.ts'
import { metaPdfModel, metaPdfQuote, metaPdfScope } from './profile.ts'
import { sendMetaPdf } from './wire.ts'

import type { MetaPdfCoverage, MetaPdfOffer } from '../../../../../shared/mexerica/meta-pdf.ts'
import type { AttachmentSource } from '../responses-attachment-bytes.ts'
import type { MetaPdfAccount, MetaPdfConnection } from './connection.ts'
import type { MetaPdfAccessProof } from './profile.ts'

export type { MetaPdfAccessProof } from './profile.ts'

export type MetaPdfContext = MetaPdfAccount &
  Readonly<{ conversationId: string; turnId: string; sessionEpoch: string }>
export type MetaPdfFile = AttachmentSource & { id: string; name: string }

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

function fileCoverage(file: MetaPdfFile): MetaPdfCoverage {
  const { range } = file

  if (
    range.kind !== 'pdf' ||
    range.firstPage !== 1 ||
    range.lastPage !== range.pageCount ||
    !Number.isSafeInteger(range.pageCount) ||
    range.pageCount < 1 ||
    !Number.isSafeInteger(file.size) ||
    file.size < 1 ||
    file.size > responsesAttachmentLimits.bytes ||
    !file.id ||
    !file.version ||
    !file.name.trim() ||
    file.name.length > 255 ||
    /[\p{Cc}\p{Cs}]/u.test(file.name)
  )
    throw metaPdfError('invalid_media')
  if (range.pageCount > metaPdfLimits.pages) throw metaPdfError('page_limit')

  return {
    pages: range.pageCount,
    textThrough: range.pageCount,
    visualThrough: Math.min(range.pageCount, metaPdfLimits.visualPages),
  }
}

async function checkedBytes(file: MetaPdfFile, context: MetaPdfContext, expected: number) {
  let bytes: Buffer | undefined

  try {
    checkAccount(context)
    file.check()
    bytes = await readBytes(file, context.signal)
    if (bytes.toString('ascii', 0, 5) !== '%PDF-') throw metaPdfError('invalid_media')
    const pdf = await PDFDocument.load(bytes, {
      updateMetadata: false,
      throwOnInvalidObject: true,
    })

    if (pdf.isEncrypted) throw metaPdfError('protected_pdf')
    const pages = pdf.getPageCount()

    if (pages > metaPdfLimits.pages) throw metaPdfError('page_limit')
    if (pages !== expected) throw metaPdfError('invalid_media')
    checkAccount(context)
    file.check()

    return bytes
  } catch (error) {
    bytes?.fill(0)
    if (context.signal.aborted) throw metaPdfError('cancelled')
    if (error instanceof MetaPdfError) throw error
    if (
      error instanceof Error &&
      error.message.startsWith('Input document to `PDFDocument.load` is encrypted.')
    )
      throw metaPdfError('protected_pdf')
    throw metaPdfError('invalid_media')
  }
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
        const { payerLabel } = await binding(context, capUsdMicros)

        return { destination: { provider: 'meta', model: metaPdfModel, payerLabel } as const }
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

        if (!isDeepStrictEqual(entry.approved, keyless(verified))) throw metaPdfError('unavailable')

        return verified.key
      }
      let bytes: Buffer | undefined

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
          transport,
        })

        await recheck()

        return result
      } catch (error) {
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
