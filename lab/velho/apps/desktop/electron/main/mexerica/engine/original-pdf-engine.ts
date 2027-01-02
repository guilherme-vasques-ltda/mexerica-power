import { randomUUID } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { resolveCapability } from '../../../../shared/mexerica/model-profile/index.ts'

import { withClaudeOriginalPdf } from './claude-original-pdf.ts'
import { withGeminiOriginalPdf } from './gemini-original-pdf.ts'
import { observation, route, scopeKey, testBody } from './original-pdf-profile.ts'
import { sendOriginalPdf } from './original-pdf-wire.ts'
import { originalPdfInstructions } from './original-pdf.ts'
import { attachmentError } from './responses-attachment-bytes.ts'
import { attachmentCoverage } from './responses-attachment-coverage.ts'

import type { CapabilityInput } from '../../../../shared/mexerica/model-profile/index.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type {
  Google,
  OriginalPdfContext,
  OriginalPdfDestination,
  Ready,
  Selection,
} from './original-pdf-profile.ts'
import type { OriginalPdfAdmission } from './original-pdf.ts'

export type { OriginalPdfContext, OriginalPdfDestination } from './original-pdf-profile.ts'

type Proof = { id: string; capability: CapabilityInput; google: Google | undefined }
const maxEntries = 128
const unavailable = () => attachmentError('unavailable')

export class OriginalPdfEngine {
  private readonly proofs = new Map<string, Proof>()
  private readonly proving = new Set<string>()
  private readonly source: NativeProviderSource | undefined

  constructor(source: NativeProviderSource | undefined) {
    this.source = source
  }

  private async authority(ready: Ready, ctx: OriginalPdfContext, guard: () => void) {
    const { owner, server } = ready.identity
    const grant = await this.source?.googleAuthority?.(
      { owner, server, teamId: ctx.team, guard },
      ctx.instanceId,
    )

    guard()

    return grant?.credentialRevision === ready.binding.revision ? grant : undefined
  }

  private observe(ready: Ready, ctx: OriginalPdfContext, selected: Selection) {
    const key = scopeKey(ready, ctx, selected.identity)
    const entry = this.proofs.get(key)

    return entry?.capability.observation?.expiresAt &&
      entry.capability.observation.expiresAt > new Date().toISOString()
      ? entry
      : undefined
  }

  async eligible(ready: Ready, ctx: OriginalPdfContext) {
    const selected = route(this.source, ready, ctx)
    const entry = selected && this.observe(ready, ctx, selected)

    if (!entry || !selected) return
    if (resolveCapability({ ...entry.capability, now: new Date().toISOString() }).status !== 'yes')
      return
    if (!(await ready.connection.key())) return
    if (
      selected.identity.provider === 'google' &&
      !isDeepStrictEqual(await this.authority(ready, ctx, ready.check), entry.google)
    )
      return
    ready.check()

    return { ...selected, proof: entry.id }
  }

  async prove(
    ready: Ready,
    ctx: OriginalPdfContext,
    signal: AbortSignal,
    check: () => void,
    confirm: (destination: OriginalPdfDestination) => Promise<boolean>,
  ) {
    const selected = route(this.source, ready, ctx)

    if (!selected) return 'route' as const
    if (await this.eligible(ready, ctx)) return 'ok' as const
    const { destination } = selected.offer
    const id = scopeKey(ready, ctx, selected.identity)

    if (this.proving.has(id)) return 'cancelled' as const
    this.proving.add(id)
    try {
      const guard = () => {
        signal.throwIfAborted()
        check()
        ready.check()
        if (!this.proving.has(id) || !isDeepStrictEqual(selected, route(this.source, ready, ctx)))
          throw unavailable()
      }
      const google =
        destination.provider === 'google' ? await this.authority(ready, ctx, guard) : undefined

      if (destination.provider === 'google' && !google) return 'route' as const
      guard()
      if (!(await confirm(destination))) return 'cancelled' as const
      guard()
      const key = await ready.connection.key()

      if (!key) return 'route' as const
      const authorize = async () => {
        if ((await ready.connection.key()) !== key) throw unavailable()
        if (google && !isDeepStrictEqual(await this.authority(ready, ctx, guard), google))
          throw unavailable()
        guard()
      }
      const marker = randomUUID()
      const body = await testBody(destination.provider, destination.model, marker)
      const reply = await sendOriginalPdf({
        ...destination,
        key,
        signal,
        body,
        authorize,
        transport: fetch,
      })

      if (reply.text.trim() !== marker) return 'unsupported' as const
      const capability = observation(ready, ctx, selected.identity, google)

      if (resolveCapability(capability).status !== 'yes') return 'unsupported' as const
      for (const [entryId, entry] of this.proofs)
        if ((entry.capability.observation?.expiresAt ?? '') <= capability.now)
          this.proofs.delete(entryId)
      if (this.proofs.size >= maxEntries && !this.proofs.has(id)) return 'unsupported' as const
      this.proofs.set(id, { id: randomUUID(), capability, google })

      return 'ok' as const
    } finally {
      this.proving.delete(id)
    }
  }

  async run(
    ready: Ready,
    ctx: OriginalPdfContext,
    options: Omit<OriginalPdfAdmission, 'access'>,
    key: () => Promise<string | null>,
    expectedProof: string,
  ) {
    const selected = await this.eligible(ready, ctx)

    if (
      !selected ||
      selected.proof !== expectedProof ||
      !isDeepStrictEqual(selected.route, options.route)
    )
      throw unavailable()
    const { destination } = selected.offer
    const entry = this.observe(ready, ctx, selected)

    if (!entry) throw unavailable()
    const access = () => {
      const current = this.observe(ready, ctx, selected)

      return current === entry &&
        isDeepStrictEqual(selected.route, route(this.source, ready, ctx)?.route)
        ? { account: ready.account, capability: entry.capability }
        : null
    }
    const credential = await key()

    if (!credential) throw unavailable()
    const pinned = async (body: object, authorizeFile: () => void) => {
      const authorize = async () => {
        if ((await key()) !== credential) throw unavailable()
        if (
          entry.google &&
          !isDeepStrictEqual(await this.authority(ready, ctx, options.check), entry.google)
        )
          throw unavailable()
        authorizeFile()
      }

      return sendOriginalPdf({
        ...destination,
        signal: options.signal,
        key: credential,
        transport: fetch,
        authorize,
        body,
      })
    }
    const request = { ...options, access }
    const result =
      destination.provider === 'anthropic'
        ? await withClaudeOriginalPdf(request, pinned)
        : await withGeminiOriginalPdf(
            {
              ...request,
              googleAuthority: async () =>
                (await this.authority(ready, ctx, options.check)) ?? null,
            },
            (body, authorizeFile) =>
              pinned(
                {
                  ...body,
                  systemInstruction: {
                    parts: [
                      {
                        text: `${originalPdfInstructions} Give citations as “excerpt” [1, p. 2] using original PDF page numbers.`,
                      },
                    ],
                  },
                  generationConfig: { maxOutputTokens: 4096 },
                },
                authorizeFile,
              ),
          )

    return { text: result.text, coverage: attachmentCoverage(options.selections, result.evidence) }
  }

  clear() {
    this.proofs.clear()
    this.proving.clear()
  }
}
