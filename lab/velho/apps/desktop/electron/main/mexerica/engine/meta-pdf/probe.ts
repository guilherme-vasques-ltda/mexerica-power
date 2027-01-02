import { randomBytes, randomUUID } from 'node:crypto'

import { PDFDocument, StandardFonts } from 'pdf-lib'

import { checkAccount, metaPdfError } from './connection.ts'
import { metaPdfMaximum, metaPdfModel, metaPdfQuote, metaPdfScope } from './profile.ts'
import { sendMetaPdf } from './wire.ts'

import type { MetaPdfDestination } from '../../../../../shared/mexerica/meta-pdf.ts'
import type { MetaPdfConnection } from './connection.ts'
import type { MetaPdfAccessProof } from './profile.ts'
import type { MetaPdfContext } from './request.ts'

const validity = 30 * 60_000
const scopeKey = ({ server, userId, teamId, sessionEpoch }: MetaPdfContext) =>
  JSON.stringify([server, userId, teamId, sessionEpoch])
const question = 'Return only the printed sample code in the answer field, with no other text.'

async function sample() {
  const code = randomBytes(12).toString('hex')
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Courier)

  pdf.addPage().drawText(code, { x: 48, y: 700, size: 24, font })

  return { code, bytes: Buffer.from(await pdf.save()) }
}

export function createMetaPdfProbe({
  connection,
  transport,
  now = Date.now,
}: {
  connection: MetaPdfConnection
  transport: typeof fetch
  now?: () => number
}) {
  const observations = new Map<string, MetaPdfAccessProof>()
  const running = new Set<string>()

  return {
    access: (context: MetaPdfContext, revision: string) => {
      const proof = observations.get(scopeKey(context))

      if (proof?.connectionRevision !== revision || proof.expiresAt <= now())
        return Promise.resolve(null)

      return Promise.resolve({ ...proof, scope: { ...proof.scope } })
    },
    async test(
      context: MetaPdfContext,
      confirm: (
        input: MetaPdfDestination & { maxUsdMicros: number },
        signal: AbortSignal,
      ) => Promise<unknown>,
    ) {
      const id = scopeKey(context)

      if (running.has(id)) throw metaPdfError('unavailable')
      running.add(id)
      const changed = new AbortController()
      const signal = AbortSignal.any([context.signal, changed.signal, AbortSignal.timeout(120_000)])
      const active = { ...context, signal }
      const stop = connection.watch(active, () => changed.abort())
      let bytes: Buffer | undefined
      const dispatch = { started: false }

      try {
        await active.authorize()
        const credential = await connection.credential(active)

        if (!credential) throw metaPdfError('unavailable')
        const maxUsdMicros = metaPdfMaximum(now())
        const destination = {
          provider: 'meta',
          model: metaPdfModel,
          payerLabel: credential.payerLabel,
        } as const

        if ((await confirm({ ...destination, maxUsdMicros }, signal)) !== true)
          throw metaPdfError('consent_required')
        const fixture = await sample()

        bytes = fixture.bytes
        await active.authorize()
        checkAccount(active)
        const latest = await connection.credential(active)

        if (latest?.revision !== credential.revision || latest.key !== credential.key)
          throw metaPdfError('unavailable')
        if (metaPdfMaximum(now()) !== maxUsdMicros) throw metaPdfError('cost_unverified')
        const response = await sendMetaPdf({
          key: credential.key,
          question,
          bytes,
          coverage: { pages: 1, textThrough: 1, visualThrough: 1 },
          signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
          onDispatch: () => {
            dispatch.started = true
            observations.delete(id)
          },
          transport,
        })

        await active.authorize()
        checkAccount(active)
        if (response.text.trim() !== fixture.code) throw metaPdfError('unavailable')
        const proof: MetaPdfAccessProof = {
          scope: metaPdfScope(active),
          model: metaPdfModel,
          operation: 'meta-pdf-inline',
          connectionRevision: credential.revision,
          payerId: credential.revision,
          revision: randomUUID(),
          capUsdMicros: maxUsdMicros,
          expiresAt: now() + validity,
        }
        const quote = metaPdfQuote({
          observation: proof,
          scope: proof.scope,
          connectionRevision: credential.revision,
          capUsdMicros: maxUsdMicros,
          now: now(),
        })

        const observed = { ...proof, expiresAt: quote.expiresAt }

        observations.set(id, observed)
        setTimeout(() => {
          if (observations.get(id) === observed) observations.delete(id)
        }, validity).unref()

        return { destination, expiresAt: quote.expiresAt }
      } catch (error) {
        if (dispatch.started) throw metaPdfError('delivery_unknown')
        throw error
      } finally {
        bytes?.fill(0)
        running.delete(id)
        stop()
      }
    },
  }
}
