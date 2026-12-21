import { randomUUID } from 'node:crypto'

import { PDFDocument, StandardFonts } from 'pdf-lib'

import { publishedProfile } from '../../../../shared/mexerica/model-profile/index.ts'

import type {
  CapabilityClaim,
  CapabilityInput,
  ModelIdentity,
} from '../../../../shared/mexerica/model-profile/index.ts'
import type { ProviderProtocol } from '../compatible-provider-bridge.ts'
import type { Binding, Connection } from './bindings.ts'
import type { NativeProviderSource } from './native-provider-selection.ts'
import type { PdfProvider } from './original-pdf-wire.ts'
import type { Identity } from './profile.ts'
import type { AttachmentRoute, Selection as AttachmentSelection } from './responses-attachments.ts'

export type Ready = {
  account: string
  identity: Identity
  binding: Binding & { revision: string }
  connection: Omit<Connection, 'protocol'> & {
    protocol: ProviderProtocol
    key: () => Promise<string | null>
  }
  check: () => void
}
export type OriginalPdfContext = {
  instanceId: string
  team: string
  chat: string
  conversation: string
  sessionEpoch: string
}
export type OriginalPdfDestination = {
  provider: PdfProvider
  model: string
  payer: 'connected-account'
}
export type OriginalPdfOffer = {
  version: 2
  mimeTypes: readonly ['application/pdf']
  limits: { count: 1; bytes: number; audioMs: 0; pages: number }
  destination: OriginalPdfDestination
}
export type Google = NonNullable<
  Awaited<ReturnType<NonNullable<NativeProviderSource['googleAuthority']>>>
>
export type Selection = { route: AttachmentRoute; identity: ModelIdentity; offer: OriginalPdfOffer }

export function acceptsOriginalPdf(selections: readonly AttachmentSelection[], maxPages: number) {
  const range = selections.at(0)?.range

  return (
    selections.length === 1 &&
    range?.kind === 'pdf' &&
    range.firstPage === 1 &&
    range.lastPage === range.pageCount &&
    range.pageCount <= maxPages
  )
}

const claudeBase = 'https://api.anthropic.com/v1'
const googleBase = 'https://generativelanguage.googleapis.com/v1beta/openai'
const revision = 'desktop-original-pdf-1'
const ttlMs = 30 * 60_000

export function route(
  source: NativeProviderSource | undefined,
  ready: Ready,
  ctx: OriginalPdfContext,
): Selection | undefined {
  const { connection, binding } = ready
  const card = source?.card(ctx.instanceId)

  if (
    binding.kind !== undefined ||
    !card ||
    card.instanceId !== ctx.instanceId ||
    card.kind !== 'card' ||
    !card.primary ||
    card.imported ||
    card.sourceInstanceId ||
    !ctx.sessionEpoch
  )
    return
  const anthropic =
    card.card === 'anthropic' &&
    connection.protocol === 'anthropic-messages' &&
    connection.baseUrl === claudeBase
  const google =
    card.card === 'google' &&
    connection.protocol === 'openai-chat' &&
    connection.baseUrl === googleBase

  if (!anthropic && !google) return
  const provider = anthropic ? 'anthropic' : 'google'
  const { model, protocol: savedFormat, baseUrl } = connection
  const identity = {
    provider,
    channel: anthropic ? 'messages' : 'generate-content',
    model,
    operation: 'document',
  } as const

  if (publishedProfile(identity)?.published.status !== 'yes') return

  return {
    identity,
    route: {
      provider,
      model,
      savedFormat,
      baseUrl,
      protocol: anthropic ? savedFormat : 'google-generate-content',
      credentials: 'api-key',
    },
    offer: {
      version: 2,
      mimeTypes: ['application/pdf'],
      limits: {
        count: 1,
        bytes: anthropic ? 24_000_000 : 14_000_000,
        audioMs: 0,
        pages: anthropic ? 100 : 1000,
      },
      destination: { provider, model, payer: 'connected-account' },
    },
  }
}

export function scopeKey(ready: Ready, context: OriginalPdfContext, identity: ModelIdentity) {
  return JSON.stringify([
    ready.account,
    ready.identity.owner,
    ready.identity.server,
    ready.identity.device,
    ready.binding.revision,
    context.team,
    context.chat,
    context.instanceId,
    context.conversation,
    context.sessionEpoch,
    identity,
  ])
}

export function observation(
  ready: Ready,
  ctx: OriginalPdfContext,
  identity: ModelIdentity,
  google: Google | undefined,
): CapabilityInput {
  const reference = randomUUID()
  const observedAt = new Date().toISOString()
  const expiresAt = new Date(Date.now() + ttlMs).toISOString()
  const scope = {
    person: ready.identity.owner,
    team: ctx.team,
    target: { kind: 'device', reference: ready.identity.device } as const,
    binding: ctx.instanceId,
    bindingRevision: ready.binding.revision,
    credentialRevision: ready.binding.revision,
    termsRevision: google?.termsRevision ?? revision,
  }
  const delivery = { client: 'desktop', adapter: revision, session: ctx.conversation }
  const claim = (kind: CapabilityClaim['evidence'][number]['kind']): CapabilityClaim => ({
    status: 'yes',
    evidence: [{ kind, reference, observedAt }],
  })

  return {
    identity,
    scope,
    delivery,
    now: observedAt,
    profile: publishedProfile(identity),
    implementation: claim('implementation'),
    policy: claim('policy'),
    choice: claim('choice'),
    observation: {
      schemaVersion: 1,
      identity,
      scope,
      observedAt,
      expiresAt,
      ids: { selected: identity.model, sent: identity.model, returned: identity.model },
      authorization: claim('authorization'),
      advertised: claim('proof'),
      access: {
        type: 'api-key',
        payer: 'connected-account',
        ...(google && { project: google.projectId, region: google.countryCode }),
      },
      proofs: [
        {
          schemaVersion: 1,
          identity,
          scope,
          delivery,
          observedAt,
          expiresAt,
          kind: 'operation',
          outcome: 'supported',
          cost: 'paid',
          consent: 'granted',
          reference,
        },
      ],
    },
  }
}

export async function testBody(provider: PdfProvider, model: string, marker: string) {
  const fixture = await PDFDocument.create()
  const font = await fixture.embedFont(StandardFonts.Helvetica)

  fixture.addPage().drawText(marker, { x: 60, y: 720, font })
  const bytes = Buffer.from(await fixture.save())

  try {
    const data = bytes.toString('base64')
    const text = 'Return only the identifier printed in the attached test PDF.'

    return provider === 'anthropic'
      ? {
          model,
          max_tokens: 64,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'document',
                  source: { type: 'base64', media_type: 'application/pdf', data },
                },
                { type: 'text', text },
              ],
            },
          ],
        }
      : {
          generationConfig: { maxOutputTokens: 64 },
          contents: [
            {
              role: 'user',
              parts: [{ inlineData: { mimeType: 'application/pdf', data } }, { text }],
            },
          ],
        }
  } finally {
    bytes.fill(0)
  }
}
